import type { TokenSafetyReport } from '@reiy/core';
import { formatMultiplier } from '@/features/market/format';

/**
 * Plain-language reading of a Token2022SafetyGuard report for consumers. `blocking` lines are the
 * only ones shown in the warning colour (design-system.md §2.2: colour only as a signal).
 */
export type SafetyTone = 'blocking' | 'ok' | 'notice';

export interface SafetyLine {
  /** Stable key, also handy in tests. */
  id: 'paused' | 'multiplier-window' | 'blocked' | 'ok' | 'multiplier' | 'delegate' | 'hook';
  tone: SafetyTone;
  text: string;
}

export const SAFETY_TEXT = {
  paused: 'Trading is paused by the issuer.',
  multiplierWindow:
    'The share multiplier is changing; trading is blocked for 15 minutes around the change.',
  blocked: 'Trading is blocked right now.',
  ok: 'OK to trade.',
  delegate:
    'The issuer can move or burn this token in any wallet (a legal requirement for tokenized securities).',
  hook: 'Every transfer runs an issuer check program.',
} as const;

/** `1 token = 1.05 shares.` */
export function multiplierText(multiplier: number): string {
  const shares = formatMultiplier(multiplier);
  return `1 token = ${shares} ${shares === '1' ? 'share' : 'shares'}.`;
}

/**
 * Blocking reasons first, then the verdict, then what the user should know before holding the
 * token. Each field maps to one sentence so nothing in the report is hidden (design-system §10).
 */
export function describeSafety(report: TokenSafetyReport): SafetyLine[] {
  const lines: SafetyLine[] = [];

  if (report.isPaused) {
    lines.push({ id: 'paused', tone: 'blocking', text: SAFETY_TEXT.paused });
  }
  if (report.inMultiplierTransitionWindow) {
    lines.push({ id: 'multiplier-window', tone: 'blocking', text: SAFETY_TEXT.multiplierWindow });
  }

  // A blocking flag wins over `canTrade`: never say "OK" next to a reason not to trade.
  if (lines.length === 0) {
    lines.push(
      report.canTrade
        ? { id: 'ok', tone: 'ok', text: SAFETY_TEXT.ok }
        : // Blocked for a reason this UI does not know yet: still say so plainly.
          { id: 'blocked', tone: 'blocking', text: SAFETY_TEXT.blocked },
    );
  }

  if (Number.isFinite(report.activeMultiplier) && report.activeMultiplier !== 1) {
    lines.push({ id: 'multiplier', tone: 'notice', text: multiplierText(report.activeMultiplier) });
  }
  if (report.permanentDelegate) {
    lines.push({ id: 'delegate', tone: 'notice', text: SAFETY_TEXT.delegate });
  }
  if (report.transferHookProgramId) {
    lines.push({ id: 'hook', tone: 'notice', text: SAFETY_TEXT.hook });
  }

  return lines;
}
