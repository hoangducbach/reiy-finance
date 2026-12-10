'use client';

import type { Command, TokenSafetyReport } from '@reiy/core';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { GlassControl } from '@/components/glass';
import { Premium } from '@/components/premium';
import { TokenCoin } from '@/components/three/token-coin';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { AssetTokenLogo } from '@/features/assets/components/asset-token-logo';
import { useTokenSafety } from '@/features/assets/hooks';
import { describeSafety } from '@/features/assets/safety-text';
import { actionLabel } from '@/features/commands/components/command-card';
import { SignalTags } from '@/features/commands/components/signal-tags';
import {
  formatCloseDate,
  formatCompactUsd,
  formatPremiumRelative,
  sessionLabel,
} from '@/features/market/format';
import { isTradableAsset } from '@/features/trade/api';
import { formatUsd, shortAddress } from '@/lib/format';
import { cn } from '@/lib/utils';
import { toPricePoints, withLivePoint } from '../chart';
import { useAssetChart } from '../hooks';
import { whySentence } from '../why';
import { PriceGlowChart } from './price-glow-chart';
import { SeverityTag } from './severity';

/** Mono caps micro-label (design-system.md §3, "Labels"). */
export const MICRO_LABEL =
  'font-mono text-[11px] tracking-[0.16em] text-muted-foreground uppercase';

/** The primary action inside bright liquid glass, like the trade dialog's "Confirm and sign". */
const GLASS_ACTION =
  'h-11 min-w-11 cursor-pointer rounded-full bg-transparent px-6 text-primary-foreground hover:bg-background/8 focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-none';

export interface CommandStageProps {
  command: Command;
  onAction: (command: Command) => void;
  onWhy: (command: Command) => void;
}

/**
 * The selected command, as the stage: a large plain-language title, ONE sentence saying why,
 * a glowing price line against the NYSE close, four key numbers and one primary action. Details
 * (close date, session, token, every safety note) wait behind a disclosure.
 */
export function CommandStage({ command, onAction, onWhy }: CommandStageProps) {
  // The logo travels between the queue and the stage; under reduced motion it just appears.
  const reduceMotion = useReducedMotion() ?? false;
  const { metrics, token } = command;
  const isDemo = !isTradableAsset(command.assetId);
  const chart = useAssetChart(isDemo ? null : command.assetId);
  const safety = useTokenSafety(isDemo ? null : token.mint);
  const history = toPricePoints(chart.data?.tokenized_prices);
  const chartLoading = chart.isPending && !isDemo;
  // Wait for the history instead of drawing the two-point fallback and then jumping.
  const points = chartLoading
    ? []
    : withLivePoint(
        history,
        metrics.priceUsd,
        metrics.referenceCloseUsd,
        Date.parse(command.updatedAt) || 0,
      );
  const closeDate = formatCloseDate(metrics.referenceDate);
  const label = actionLabel(command);
  const hasTrade = command.action.kind !== 'view';

  return (
    <article aria-labelledby="stage-title" className="flex flex-col gap-7">
      <div className="flex items-start justify-between gap-6">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <motion.span
              layoutId={reduceMotion ? undefined : `logo-${command.id}`}
              className="inline-flex"
            >
              <AssetTokenLogo
                assetImage={command.assetImage}
                fallbackText={token.symbol}
                issuerId={token.issuerId}
                size="sm"
              />
            </motion.span>
            <SeverityTag severity={command.severity} />
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            <span className="truncate text-sm text-muted-foreground">
              {command.assetName} <span className="font-mono text-xs">{token.symbol}</span>
            </span>
          </div>
          <h2
            id="stage-title"
            className="max-w-[22ch] text-3xl leading-[1.1] font-light tracking-[-0.03em] text-balance text-foreground md:text-[2.75rem]"
          >
            {command.title}
          </h2>
          <p className="max-w-[62ch] text-base leading-relaxed text-muted-foreground">
            {whySentence(command)}
          </p>
          <SignalTags command={command} />
        </div>
        {/* Decoration: the ticker is in the text beside it. Small, 2D until WebGL is ready. */}
        <TokenCoin
          symbol={token.symbol}
          imageUrl={command.assetImage}
          size="md"
          interactive={false}
          className="hidden xl:block"
        />
      </div>

      <PriceGlowChart
        points={points}
        reference={metrics.referenceCloseUsd}
        referenceLabel={closeDate ? `NYSE close ${closeDate}` : 'NYSE close'}
        loading={chartLoading}
      />

      <dl className="grid grid-cols-2 gap-x-6 gap-y-5 border-y border-foreground/10 py-5 sm:grid-cols-4">
        <Metric label="Price">
          <span className="text-foreground">{formatUsd(metrics.priceUsd)}</span>
        </Metric>
        <Metric
          label="vs close"
          hint="How far the token's price is from the stock's last closing price on the NYSE."
        >
          <VsClose command={command} />
        </Metric>
        <Metric
          label="Liquidity"
          hint="Money in the token's trading pools. More liquidity means orders fill closer to the shown price."
        >
          <span className="text-foreground">{formatCompactUsd(metrics.reserveUsd)}</span>
        </Metric>
        <Metric label="Safety" hint="Reiy checks the token's on-chain rules before every trade.">
          <SafetyValue
            command={command}
            report={safety.data}
            pending={safety.isPending && !isDemo}
          />
        </Metric>
      </dl>

      <div className="flex flex-wrap items-center gap-3">
        <GlassControl tone="bright">
          <Button
            variant="ghost"
            onClick={() => (hasTrade ? onAction(command) : onWhy(command))}
            aria-label={`${label} — ${token.symbol}`}
            aria-keyshortcuts={command.action.kind === 'buy' ? 'Enter B' : 'Enter'}
            className={GLASS_ACTION}
          >
            {label}
          </Button>
        </GlassControl>
        {hasTrade ? (
          <Button
            variant="outline"
            onClick={() => onWhy(command)}
            aria-label={`Why? — ${token.symbol}`}
            className="h-11 min-w-11 cursor-pointer rounded-full border-border-strong bg-background/40 px-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Why?
          </Button>
        ) : null}
      </div>

      <details className="group rounded-xl">
        <summary className="flex h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-lg pr-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          <ChevronDown
            aria-hidden="true"
            className="size-4 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
          />
          Details
        </summary>
        <dl className="mt-2 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
          <DetailRow label="NYSE close">
            {formatUsd(metrics.referenceCloseUsd)}
            {closeDate ? ` · ${closeDate}` : ''}
          </DetailRow>
          <DetailRow label="Market">{sessionLabel(metrics.session)}</DetailRow>
          <DetailRow label="Token">
            {token.symbol}
            {token.issuerId ? ` · ${token.issuerId}` : ''} ·{' '}
            <span className="font-mono">{shortAddress(token.mint)}</span>
          </DetailRow>
          {safety.data ? (
            <DetailRow label="Safety">
              <ul className="flex flex-col gap-1">
                {describeSafety(safety.data).map((line) => (
                  <li
                    key={line.id}
                    className={line.tone === 'blocking' ? 'text-warning' : undefined}
                  >
                    {line.text}
                  </li>
                ))}
              </ul>
            </DetailRow>
          ) : null}
        </dl>
      </details>
    </article>
  );
}

function Metric({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <dt className={MICRO_LABEL}>
        {hint ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="relative cursor-help rounded-sm font-mono tracking-[0.16em] uppercase underline decoration-dotted decoration-muted-foreground/60 underline-offset-4 after:absolute after:-inset-x-2 after:-inset-y-3 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {label}
              </button>
            </TooltipTrigger>
            <TooltipContent className="max-w-64 text-sm normal-case tracking-normal">
              {hint}
            </TooltipContent>
          </Tooltip>
        ) : (
          label
        )}
      </dt>
      <dd className="truncate text-lg tabular-nums">{children}</dd>
    </div>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className={MICRO_LABEL}>{label}</dt>
      <dd className="text-foreground/90 tabular-nums">{children}</dd>
    </>
  );
}

/** A buy's discount is the reason to buy, so it reads neutrally (as in the feed); moves keep signs. */
function VsClose({ command }: { command: Command }) {
  const premium = command.metrics.premiumPct;
  if (command.action.kind === 'buy' && premium !== null) {
    const Icon = premium < 0 ? ArrowDownRight : ArrowUpRight;
    const relative = formatPremiumRelative(premium);
    return (
      <span className="inline-flex items-center gap-1 text-foreground">
        {relative !== 'at' ? <Icon aria-hidden="true" className="size-4" /> : null}
        {relative}
      </span>
    );
  }
  return <Premium value={premium} suffix="" />;
}

function SafetyValue({
  command,
  report,
  pending,
}: {
  command: Command;
  report: TokenSafetyReport | undefined;
  pending: boolean;
}) {
  const blocked = report ? !report.canTrade || report.isPaused : command.type === 'safety_alert';
  if (blocked) {
    return (
      <span className="inline-flex items-center gap-1.5 text-warning">
        <ShieldAlert aria-hidden="true" className="size-4" />
        Blocked
      </span>
    );
  }
  if (!report && pending) {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <ShieldQuestion aria-hidden="true" className="size-4" />
        Checking…
      </span>
    );
  }
  if (!report) {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <ShieldQuestion aria-hidden="true" className="size-4" />
        At trade
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-foreground')}>
      <ShieldCheck aria-hidden="true" className="size-4 text-positive" />
      Clear
    </span>
  );
}
