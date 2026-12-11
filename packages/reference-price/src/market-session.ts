import type { MarketSessionState } from '@reiy/core';
import { NYSE_EARLY_CLOSES, NYSE_FULL_DAY_HOLIDAYS } from './nyse-calendar.js';

export const MARKET_TIME_ZONE = 'America/New_York';

// Session boundaries in minutes after ET midnight.
const PRE_MARKET_OPEN = 4 * 60;
const REGULAR_OPEN = 9 * 60 + 30;
const REGULAR_CLOSE = 16 * 60;
const EARLY_REGULAR_CLOSE = 13 * 60;
const AFTER_HOURS_CLOSE = 20 * 60;
const EARLY_AFTER_HOURS_CLOSE = 17 * 60;

const etFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: MARKET_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

interface EtWallClock {
  /** Calendar date in ET, YYYY-MM-DD. */
  date: string;
  weekday: string;
  minuteOfDay: number;
}

function toEtWallClock(at: Date): EtWallClock {
  const parts = new Map(etFormatter.formatToParts(at).map((p) => [p.type, p.value]));
  const part = (type: Intl.DateTimeFormatPartTypes): string => {
    const value = parts.get(type);
    if (value === undefined) throw new Error(`Intl did not return the ${type} part`);
    return value;
  };
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    weekday: part('weekday'),
    minuteOfDay: Number(part('hour')) * 60 + Number(part('minute')),
  };
}

/**
 * Classify the NYSE/NASDAQ trading session at an instant, in America/New_York
 * time (DST handled by Intl). Pre-market 04:00–09:30, regular 09:30–16:00,
 * after-hours 16:00–20:00; on early-close days regular ends 13:00 and
 * after-hours 17:00. Weekends and full-day holidays are CLOSED.
 */
export function classifyMarketSession(at: Date): MarketSessionState {
  if (Number.isNaN(at.getTime())) throw new RangeError('Invalid date');
  const { date, weekday, minuteOfDay } = toEtWallClock(at);

  if (weekday === 'Sat' || weekday === 'Sun') return 'CLOSED';
  if (NYSE_FULL_DAY_HOLIDAYS.has(date)) return 'CLOSED';

  const earlyClose = NYSE_EARLY_CLOSES.has(date);
  const regularClose = earlyClose ? EARLY_REGULAR_CLOSE : REGULAR_CLOSE;
  const afterHoursClose = earlyClose ? EARLY_AFTER_HOURS_CLOSE : AFTER_HOURS_CLOSE;

  if (minuteOfDay < PRE_MARKET_OPEN) return 'CLOSED';
  if (minuteOfDay < REGULAR_OPEN) return 'PRE_MARKET';
  if (minuteOfDay < regularClose) return 'REGULAR';
  if (minuteOfDay < afterHoursClose) return 'AFTER_HOURS';
  return 'CLOSED';
}

/** ET minute of day after which the day's end-of-day bar is expected to be published. */
const EOD_PUBLISH_MINUTE = AFTER_HOURS_CLOSE;
const STEP_MS = 15 * 60 * 1000;
/** Look at most this far ahead; long weekends plus a holiday fit easily. */
const MAX_LOOKAHEAD_MS = 7 * 24 * 60 * 60 * 1000;

function isTradingDay(clock: EtWallClock): boolean {
  return (
    clock.weekday !== 'Sat' && clock.weekday !== 'Sun' && !NYSE_FULL_DAY_HOLIDAYS.has(clock.date)
  );
}

/**
 * The next instant after `at` when a new end-of-day bar is expected: 20:00 ET on the next NYSE
 * trading day (today if it is a trading day before 20:00 ET). Walks forward in 15-minute steps so
 * DST changes are handled by Intl instead of manual offsets; the result can be up to 15 minutes
 * after the exact boundary, which is fine for cache expiry.
 */
export function nextEodPublishAt(at: Date): Date {
  if (Number.isNaN(at.getTime())) throw new RangeError('Invalid date');
  const start = Math.floor(at.getTime() / STEP_MS) * STEP_MS + STEP_MS;
  for (let t = start; t - at.getTime() <= MAX_LOOKAHEAD_MS; t += STEP_MS) {
    const clock = toEtWallClock(new Date(t));
    if (!isTradingDay(clock) || clock.minuteOfDay < EOD_PUBLISH_MINUTE) continue;
    // Only the step that crosses 20:00 ET counts; later steps of the same evening do not.
    const previous = toEtWallClock(new Date(t - STEP_MS));
    if (previous.date !== clock.date || previous.minuteOfDay < EOD_PUBLISH_MINUTE) {
      return new Date(t);
    }
  }
  throw new Error('No NYSE trading day found within 7 days');
}

/**
 * The ET date (YYYY-MM-DD) of the latest trading day whose end-of-day bar should already be
 * published at `at`. Used to tell a fresh EOD bar from a stale one.
 */
export function latestPublishedEodDate(at: Date): string {
  if (Number.isNaN(at.getTime())) throw new RangeError('Invalid date');
  for (let t = at.getTime(); at.getTime() - t <= MAX_LOOKAHEAD_MS; t -= STEP_MS) {
    const clock = toEtWallClock(new Date(t));
    if (isTradingDay(clock) && clock.minuteOfDay >= EOD_PUBLISH_MINUTE) return clock.date;
  }
  throw new Error('No NYSE trading day found within 7 days');
}

/** The ET calendar date (YYYY-MM-DD) of an instant. */
export function etDateOf(at: Date): string {
  if (Number.isNaN(at.getTime())) throw new RangeError('Invalid date');
  return toEtWallClock(at).date;
}

/**
 * The ET date (YYYY-MM-DD) of the latest NYSE trading day whose regular session has ended at `at`
 * (16:00 ET, 13:00 on early-close days). Its close is final, unlike today's while the market is
 * open.
 */
export function latestRegularCloseDate(at: Date): string {
  if (Number.isNaN(at.getTime())) throw new RangeError('Invalid date');
  for (let t = at.getTime(); at.getTime() - t <= MAX_LOOKAHEAD_MS; t -= STEP_MS) {
    const clock = toEtWallClock(new Date(t));
    const close = NYSE_EARLY_CLOSES.has(clock.date) ? EARLY_REGULAR_CLOSE : REGULAR_CLOSE;
    if (isTradingDay(clock) && clock.minuteOfDay >= close) return clock.date;
  }
  throw new Error('No NYSE trading day found within 7 days');
}
