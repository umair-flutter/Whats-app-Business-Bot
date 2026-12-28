import { addDaysYmd, partsInTz, weekdayOfYmd, zonedToUtc } from '../lib/time.js';
import type { Client } from '../types.js';

export interface Slot {
  start: Date;
  end: Date;
  free: number;
}

/** Days (YYYY-MM-DD, client tz) that have at least one opening hour, starting today. */
export function bookableDays(client: Pick<Client, 'booking_config' | 'business_hours' | 'timezone'>, now = new Date()): string[] {
  const hours = client.booking_config.hours ?? client.business_hours;
  const today = partsInTz(now, client.timezone).ymd;
  const out: string[] = [];
  for (let i = 0; i < Math.max(1, client.booking_config.days_ahead); i++) {
    const day = addDaysYmd(today, i);
    if ((hours[weekdayOfYmd(day)] ?? []).length) out.push(day);
  }
  return out;
}

/**
 * Generate slots for one day and subtract existing bookings.
 * `taken` = start times (ms) of confirmed bookings → count per start.
 * `durationMin` lets a 60-min service occupy two 30-min grid slots.
 */
export function slotsForDay(
  client: Pick<Client, 'booking_config' | 'business_hours' | 'timezone'>,
  ymd: string,
  bookings: { starts_at: Date; ends_at: Date }[],
  durationMin?: number,
  now = new Date(),
): Slot[] {
  const cfg = client.booking_config;
  const hours = cfg.hours ?? client.business_hours;
  const step = Math.max(5, cfg.slot_minutes || 30);
  const dur = Math.max(step, durationMin || step);
  const earliest = now.getTime() + (cfg.min_notice_minutes ?? 0) * 60000;
  const out: Slot[] = [];
  for (const [open, close] of hours[weekdayOfYmd(ymd)] ?? []) {
    const startUtc = zonedToUtc(ymd, open, client.timezone).getTime();
    let endUtc = zonedToUtc(ymd, close, client.timezone).getTime();
    if (endUtc <= startUtc) endUtc += 24 * 3600 * 1000; // closes after midnight
    for (let t = startUtc; t + dur * 60000 <= endUtc; t += step * 60000) {
      if (t < earliest) continue;
      const s = t;
      const e = t + dur * 60000;
      // overlapping bookings count against capacity
      const overlapping = bookings.filter((b) => b.starts_at.getTime() < e && b.ends_at.getTime() > s).length;
      const free = (cfg.capacity || 1) - overlapping;
      if (free > 0) out.push({ start: new Date(s), end: new Date(e), free });
    }
  }
  return out;
}
