'use client';

import { Check } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { Premium } from '@/components/premium';
import { TRANSLUCENT_PANEL } from '@/components/glass';
import { CardBody, CardContainer, CardItem } from '@/components/ui/3d-card';
import { formatCompactUsd } from '@/features/market/format';
import { useMediaQuery } from '@/hooks/use-media-query';
import { formatUsd } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { TokenOption } from '../token-options';
import { AssetTokenLogo } from './asset-token-logo';

/**
 * "Ways to own {asset} on Solana": one row per Solana token. Rows act as a single-choice list
 * (`aria-pressed`) that picks the token whose safety and trade area are shown.
 *
 * Every row sits in the same 3D card tree (tilt toward the pointer), so picking a token never
 * remounts its button and keyboard focus stays put; only the selected row lifts its content off
 * the surface. With reduced motion, or on touch screens (a tap would leave the row tilted), the
 * rows are flat.
 */
export function TokenOptionList({
  assetImage = null,
  options,
  selectedMint,
  onSelect,
  hasReference,
}: {
  /** The stock's logo; each row shows it with the token issuer's logo as a badge. */
  assetImage?: string | null;
  options: readonly TokenOption[];
  selectedMint: string | null;
  onSelect: (mint: string) => void;
  hasReference: boolean;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const canHover = useMediaQuery('(hover: hover) and (pointer: fine)', true);
  const tilt = canHover && !reduceMotion;

  return (
    <ul className="flex flex-col gap-2">
      {options.map((option) => {
        const selected = option.mint === selectedMint;
        const lift = tilt && selected;
        const button = (
          <button
            type="button"
            aria-pressed={selected}
            data-tilt={tilt ? '' : undefined}
            onClick={() => onSelect(option.mint)}
            className={cn(
              'flex min-h-11 w-full cursor-pointer flex-col gap-2 rounded-xl border px-4 py-3 text-left transition-colors duration-150',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              TRANSLUCENT_PANEL,
              selected
                ? 'border-foreground/20 bg-linear-to-br from-foreground/10 via-card/70 to-card/60 shadow-xl ring-1 shadow-black/60 ring-foreground/10'
                : 'hover:border-foreground/16 hover:bg-popover/70',
            )}
          >
            <Layer as3d={tilt} depth={lift ? 28 : 0}>
              <span className="flex w-full items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2.5">
                  {/* Decorative: the symbol and issuer name follow as text. */}
                  <AssetTokenLogo
                    assetImage={assetImage}
                    fallbackText={option.symbol}
                    issuerId={option.issuerId}
                    size="sm"
                    className="self-center"
                  />
                  <span className="font-mono text-sm font-medium text-foreground">
                    {option.symbol}
                  </span>
                  {option.issuerName ? (
                    <span className="truncate text-sm text-muted-foreground">
                      {option.issuerName}
                    </span>
                  ) : null}
                </span>
                <span className="flex items-center gap-2">
                  <span
                    className={cn(
                      'text-foreground tabular-nums',
                      selected ? 'text-lg font-light' : 'text-base',
                    )}
                  >
                    {formatUsd(option.priceUsd)}
                  </span>
                  {selected ? (
                    <Check aria-hidden="true" className="size-4 text-foreground" />
                  ) : null}
                </span>
              </span>
            </Layer>

            <Layer as3d={tilt} depth={lift ? 14 : 0}>
              <span className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <span className="flex gap-1.5">
                  {option.cheapest ? <OptionBadge>Cheapest</OptionBadge> : null}
                  {option.deepest ? <OptionBadge>Deepest</OptionBadge> : null}
                </span>
                <span className="flex flex-wrap items-center gap-x-3 font-mono text-xs text-muted-foreground tabular-nums">
                  {hasReference ? <Premium value={option.premiumPct} /> : null}
                  <span>reserve {formatCompactUsd(option.reserveUsd)}</span>
                </span>
              </span>
            </Layer>
          </button>
        );

        return (
          <li key={option.mint}>
            {tilt ? (
              <CardContainer containerClassName="block py-0" className="w-full">
                <CardBody className="h-auto w-full">{button}</CardBody>
              </CardContainer>
            ) : (
              button
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A row of the option: a 3D layer at `depth` px inside the tilting card, or a plain span. */
function Layer({ as3d, depth, children }: { as3d: boolean; depth: number; children: ReactNode }) {
  if (!as3d) return <span className="flex w-full">{children}</span>;
  return (
    <CardItem as="span" translateZ={depth} className="flex w-full">
      {children}
    </CardItem>
  );
}

function OptionBadge({ children }: { children: string }) {
  return (
    <span className="rounded-full border border-border-strong bg-background/60 px-2 py-0.5 font-mono text-[11px] tracking-[0.12em] text-foreground uppercase">
      {children}
    </span>
  );
}
