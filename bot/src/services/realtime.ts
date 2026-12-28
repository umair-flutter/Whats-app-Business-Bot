import type { Response } from 'express';

/** Tiny Server-Sent-Events hub: the staff inbox subscribes per client (tenant). */
const subs = new Map<string, Set<Response>>();

export function subscribe(clientId: string, res: Response) {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  let set = subs.get(clientId);
  if (!set) subs.set(clientId, (set = new Set()));
  set.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  res.on('close', () => {
    clearInterval(ping);
    set!.delete(res);
  });
}

export type RealtimeEvent =
  | 'message'
  | 'message_status'
  | 'session'
  | 'order'
  | 'booking'
  | 'broadcast';

export function publish(clientId: string, event: RealtimeEvent, data: unknown) {
  const set = subs.get(clientId);
  if (!set?.size) return;
  const chunk = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) res.write(chunk);
}
