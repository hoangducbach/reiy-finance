import type { TokenSafetyReport, TradeBlockReason } from '@reiy/core';

/** Buying and selling are locked ±15 minutes around a scheduled multiplier change (spec §2.2). */
export const MULTIPLIER_GUARD_WINDOW_SEC = 15 * 60;

/** Scaled UI Amount extension values as stored on the mint. */
export interface ScaledUiAmountState {
  multiplier: number;
  newMultiplier: number;
  /** Unix timestamp (seconds) at which `newMultiplier` takes over. 0 means none scheduled. */
  newMultiplierEffectiveTimestamp: bigint;
}

/** The parts of a mint account the safety guard needs, already decoded. */
export interface DecodedMintState {
  mint: string;
  isToken2022: boolean;
  decimals: number;
  paused: boolean;
  scaledUiAmount: ScaledUiAmountState | null;
  permanentDelegate: string | null;
  transferHookProgramId: string | null;
}

/**
 * Applies the Token2022SafetyGuard rules (spec §2.2) to a decoded mint.
 * Pure: the caller supplies the current time in Unix seconds.
 */
export function evaluateMintSafety(state: DecodedMintState, nowSec: number): TokenSafetyReport {
  let activeMultiplier = 1;
  let inMultiplierTransitionWindow = false;

  if (state.scaledUiAmount) {
    const { multiplier, newMultiplier, newMultiplierEffectiveTimestamp } = state.scaledUiAmount;
    const effectiveTs = Number(newMultiplierEffectiveTimestamp);
    activeMultiplier = nowSec >= effectiveTs ? newMultiplier : multiplier;
    inMultiplierTransitionWindow =
      effectiveTs > 0 && Math.abs(nowSec - effectiveTs) <= MULTIPLIER_GUARD_WINDOW_SEC;
  }

  let blockReason: TradeBlockReason | undefined;
  if (state.paused) {
    blockReason = 'MINT_PAUSED_BY_ISSUER';
  } else if (inMultiplierTransitionWindow) {
    blockReason = 'MULTIPLIER_TRANSITION_WINDOW';
  }

  const report: TokenSafetyReport = {
    mint: state.mint,
    isToken2022: state.isToken2022,
    decimals: state.decimals,
    isPaused: state.paused,
    inMultiplierTransitionWindow,
    activeMultiplier,
    permanentDelegate: state.permanentDelegate,
    transferHookProgramId: state.transferHookProgramId,
    canTrade: blockReason === undefined,
  };
  if (blockReason !== undefined) {
    report.blockReason = blockReason;
  }
  return report;
}
