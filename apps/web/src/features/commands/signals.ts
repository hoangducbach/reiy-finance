import type { Command, SignalConfidence, SignalConfidenceLevel } from '@reiy/core';
import { formatUsdAmount } from '@/features/market/format';

/**
 * Display text for a buy command's sizing and confidence (spec §8.6). Pure, so the card, the
 * stage and their tests share one wording.
 */

const wholeUsd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

export const CONFIDENCE_LABEL: Record<SignalConfidenceLevel, string> = {
  rare: 'Rare',
  uncommon: 'Uncommon',
  common: 'Common',
};

/** `3200` → `Size ≤ $3,200`; below $1 there is no useful size. */
export function sizeText(maxSizeUsd: number): string {
  return maxSizeUsd >= 1 ? `Size ≤ ${wholeUsd.format(maxSizeUsd)}` : 'Size < $1';
}

/** Impact in percent with enough digits to not read as zero: `0.0039` → `<0.01%`. */
export function impactPctText(impactPct: number): string {
  if (impactPct < 0.01) return '<0.01%';
  if (impactPct < 0.1) return `${impactPct.toFixed(2)}%`;
  return `${impactPct.toFixed(1)}%`;
}

/** `impact 0.1% at $20`. */
export function impactText(command: Command, impactPct: number): string {
  const amount = formatUsdAmount(command.action.suggestedAmountUsd) ?? '$20';
  return `impact ${impactPctText(impactPct)} at ${amount}`;
}

/** `2.1σ`, `−0.4σ` (real minus sign). */
export function sigmaText(sigma: number): string {
  const size = Math.abs(sigma).toFixed(1);
  return sigma < 0 && size !== '0.0' ? `−${size}σ` : `${size}σ`;
}

/** `Rare · 2.1σ`. */
export function confidenceTagText(confidence: SignalConfidence): string {
  return `${CONFIDENCE_LABEL[confidence.level]} · ${sigmaText(confidence.sigma)}`;
}

/** One sentence for the tooltip. */
export function confidenceHint(confidence: SignalConfidence): string {
  const direction = confidence.sigma >= 0 ? 'deeper' : 'shallower';
  const size = Math.abs(confidence.sigma).toFixed(1);
  return `Today's discount is ${size} standard deviations ${direction} than this token's usual gap over the last ${confidence.sessions} NYSE sessions, and deeper than on ${Math.round(confidence.percentile)}% of them.`;
}

/** The sizing and confidence a buy command carries, or `null` when it has none. */
export function buySignals(command: Command): {
  maxSizeUsd: number | null;
  impactPct: number | null;
  confidence: SignalConfidence | null;
} | null {
  if (command.action.kind !== 'buy') return null;
  const { maxSizeUsd, impactAt20Pct, confidence } = command.metrics;
  const signals = {
    maxSizeUsd: isFiniteNumber(maxSizeUsd) ? maxSizeUsd : null,
    impactPct: isFiniteNumber(impactAt20Pct) ? impactAt20Pct : null,
    confidence: confidence ?? null,
  };
  return signals.maxSizeUsd === null && signals.impactPct === null && signals.confidence === null
    ? null
    : signals;
}

function isFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
