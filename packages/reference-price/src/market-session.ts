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
