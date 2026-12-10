import type { SafetyLine } from '@/features/assets/safety-text';
import type { GlobeSafety } from './globe-data';

export type GlobeSafetyTone = 'ok' | 'blocking' | 'unknown';

export interface GlobeSafetyStatus {
  tone: GlobeSafetyTone;
  /** Two or three words for the HUD: it has no room for the full report. */
  text: string;
  /** One word for the list's Safety column. */
  short: string;
}

const SHORT: Record<SafetyLine['id'], string> = {
  paused: 'Paused by issuer',
  'multiplier-window': 'Multiplier window',
  blocked: 'Trading blocked',
  ok: 'OK to trade',
  multiplier: 'OK to trade',
  delegate: 'OK to trade',
  hook: 'OK to trade',
};

/**
 * The safety words for one asset: the live report's verdict when the HUD has one, else what the
 * Command Feed implies (a safety alert, or a command that the guard let through), else a plain
 * reminder that the guard runs before every trade.
 */
export function globeSafetyStatus(
  fromFeed: GlobeSafety,
  live: SafetyLine | null = null,
): GlobeSafetyStatus {
  if (live) {
    const blocking = live.tone === 'blocking';
    return {
      tone: blocking ? 'blocking' : 'ok',
      text: SHORT[live.id],
      short: blocking ? 'Blocked' : 'OK',
    };
  }
  if (fromFeed === 'alert') return { tone: 'blocking', text: 'Trading blocked', short: 'Blocked' };
  if (fromFeed === 'ok') return { tone: 'ok', text: 'OK to trade', short: 'OK' };
  return { tone: 'unknown', text: 'Checked before trade', short: 'At trade' };
}
