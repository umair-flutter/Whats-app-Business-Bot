/** Timezone helpers built on Intl (no extra dependency). All business logic runs in the client's timezone. */

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export function partsInTz(date: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    y: Number(p.year),
    m: Number(p.month),
    d: Number(p.day),
    hh: Number(p.hour),
    mm: Number(p.minute),
    weekday: String(p.weekday).toLowerCase().slice(0, 3) as (typeof WEEKDAYS)[number],
    ymd: `${p.year}-${p.month}-${p.day}`,
  };
}

/** Offset of `tz` from UTC at `date`, in minutes (e.g. Asia/Karachi → +300). */
export function tzOffsetMinutes(date: Date, tz: string): number {
  const p = partsInTz(date, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm);
  return Math.round((asUtc - Math.floor(date.getTime() / 60000) * 60000) / 60000);
}

/** Convert a wall-clock time in `tz` ("2026-12-01", "14:30") to a UTC Date. DST-safe. */
export function zonedToUtc(ymd: string, hm: string, tz: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  const [hh, mm] = hm.split(':').map(Number);
  const guess = Date.UTC(y!, m! - 1, d!, hh!, mm!);
  let off = tzOffsetMinutes(new Date(guess), tz);
  let utc = guess - off * 60000;
  const off2 = tzOffsetMinutes(new Date(utc), tz);
  if (off2 !== off) utc = guess - off2 * 60000;
  return new Date(utc);
}

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d! + days));
  return t.toISOString().slice(0, 10);
}

export function weekdayOfYmd(ymd: string): (typeof WEEKDAYS)[number] {
  const [y, m, d] = ymd.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay()]!;
}

const toMin = (hm: string) => {
  const [h, m] = hm.split(':').map(Number);
  return h! * 60 + m!;
};

/** Is the business open right now? hours = {"mon":[["09:00","17:00"]], ...}. Supports ranges past midnight ("18:00"-"02:00"). */
export function isOpen(hours: Record<string, [string, string][]> | null | undefined, tz: string, now = new Date()): boolean {
  if (!hours || !Object.keys(hours).length) return true;
  const p = partsInTz(now, tz);
  const minute = p.hh * 60 + p.mm;
  const today = hours[p.weekday] ?? [];
  for (const [a, b] of today) {
    const s = toMin(a);
    const e = toMin(b);
    if (e > s ? minute >= s && minute < e : minute >= s) return true;
  }
  // Yesterday's range that runs past midnight.
  const yIdx = (WEEKDAYS.indexOf(p.weekday) + 6) % 7;
  for (const [a, b] of hours[WEEKDAYS[yIdx]!] ?? []) {
    if (toMin(b) <= toMin(a) && minute < toMin(b)) return true;
  }
  return false;
}

const LOCALES = { en: 'en-GB', ur: 'ur-PK', ar: 'ar' } as const;

export function fmtDate(d: Date, tz: string, lang: keyof typeof LOCALES = 'en'): string {
  return new Intl.DateTimeFormat(LOCALES[lang], { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' }).format(d);
}

export function fmtTime(d: Date, tz: string, lang: keyof typeof LOCALES = 'en'): string {
  return new Intl.DateTimeFormat(LOCALES[lang], { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
}

export function fmtMoney(n: number, currency: string): string {
  const v = Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${currency} ${v}`;
}
