import type { Command } from '@reiy/core';
import { formatCloseDate, formatCompactUsd } from '@/features/market/format';
import { formatUsd } from '@/lib/format';

/** `-1.04` → `1.0%`: the size of a gap; the sentence says the direction in words. */
function size(premiumPct: number): string {
  return `${(Math.round(Math.abs(premiumPct) * 10) / 10).toFixed(1)}%`;
}

/**
 * The one clause the confidence adds (spec §8.6), only when the discount is unusual: a common
 * discount is already said by the tag.
 */
function rarity(command: Command): string {
  const confidence = command.metrics.confidence;
  if (!confidence || confidence.level === 'common') return '';
  const { sessions } = confidence;
  // `percentile` is the share of sessions with a smaller discount; the rest were at least as deep.
  const asDeep = Math.round(((100 - confidence.percentile) / 100) * sessions);
  return asDeep === 0
    ? `; none of the last ${sessions} NYSE sessions saw a gap this deep`
    : `; only ${asDeep} of the last ${sessions} NYSE sessions saw a gap this deep`;
}

/**
 * ONE plain-language sentence that says why the command exists, built only from its metrics
 * (spec §8.1: every number comes from the same snapshot). No jargon: "NYSE close" is the one term,
 * and it always carries its date.
 */
export function whySentence(command: Command): string {
  const { token, metrics, assetName } = command;
  const price = metrics.priceUsd !== null ? formatUsd(metrics.priceUsd) : null;
  const close = metrics.referenceCloseUsd !== null ? formatUsd(metrics.referenceCloseUsd) : null;
  const date = formatCloseDate(metrics.referenceDate);
  const closeText = close ? `${close}${date ? ` on ${date}` : ''}` : null;
  const premium = metrics.premiumPct;

  switch (command.type) {
    case 'buy_below_reference': {
      if (price && closeText && premium !== null) {
        const depth =
          metrics.reserveUsd !== null
            ? `, and ${formatCompactUsd(metrics.reserveUsd)} is available to trade`
            : '';
        return `${token.symbol} costs ${price}, ${size(premium)} less than ${assetName}'s NYSE close of ${closeText}${depth}${rarity(command)}.`;
      }
      return `${token.symbol} trades below ${assetName}'s last NYSE close.`;
    }
    case 'off_hours_gap': {
      const direction = premium !== null && premium < 0 ? 'below' : 'above';
      if (premium !== null && closeText) {
        return `The NYSE is closed, and ${token.symbol} has moved ${size(premium)} ${direction} its last close (${closeText}).`;
      }
      return `The NYSE is closed, and ${token.symbol} has moved away from its last close.`;
    }
    case 'safety_alert':
      return `Reiy checks every token before a trade; ${token.symbol} fails that check right now, so trading it is off.`;
    case 'take_profit':
      return `Your ${token.symbol} is worth more than you paid; selling half keeps part of the gain.`;
  }
}
