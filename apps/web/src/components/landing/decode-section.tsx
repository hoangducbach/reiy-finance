'use client';

import { CircleCheck, Info, type LucideIcon } from 'lucide-react';
import { motion, MotionConfig, useInView } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { FROSTED_PANEL } from '@/components/glass';
import { EncryptedText } from '@/components/ui/encrypted-text';
import { cn } from '@/lib/utils';
import { Eyebrow } from './eyebrow';
import { Key } from './key';
import { EASE_OUT, usePrefersReducedMotion } from './motion';

export type DecodeTone = 'pass' | 'notice';

export interface DecodeRow {
  /** Token-2022 extension, shown in mono caps. */
  label: string;
  value: string;
  tone: DecodeTone;
}

/** A sample safety read: the four extensions the Token2022SafetyGuard checks (spec §2.1). */
export const DECODE_ROWS: readonly DecodeRow[] = [
  { label: 'Pausable', value: 'not paused', tone: 'pass' },
  { label: 'Scaled UI multiplier', value: 'stable', tone: 'pass' },
  { label: 'Permanent delegate', value: 'issuer can move tokens', tone: 'notice' },
  { label: 'Transfer hook', value: 'none', tone: 'pass' },
];

/** Status markers: a signal color, an icon and the words, never color alone (§2.2). */
const TONE: Record<DecodeTone, { Icon: LucideIcon; className: string; srPrefix: string }> = {
  pass: { Icon: CircleCheck, className: 'text-positive', srPrefix: 'OK:' },
  // Disclosed, not blocking: neutral with an info icon (design-system.md §7, Badge).
  notice: { Icon: Info, className: 'text-foreground', srPrefix: 'Note:' },
};

/** Time between two rows starting to decode. */
export const DECODE_STEP_MS = 650;

/**
 * "Before you sign, Reiy decodes the token.": a near full-screen section that plays once when
 * it scrolls into view. The four rows of a sample safety report decode one after another with
 * Aceternity `EncryptedText`. The `<dl>` always holds the real words for assistive tech; the
 * scrambled glyphs are hidden from it. Under reduced motion every row shows its final text.
 */
export function DecodeSection() {
  const reduceMotion = usePrefersReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);
  const inView = useInView(panelRef, { once: true, amount: 0.45 });
  // Rows with an index below `step` are decoding or decoded.
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!inView || reduceMotion || step >= DECODE_ROWS.length) return;
    const timer = window.setTimeout(() => setStep(step + 1), step === 0 ? 0 : DECODE_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [inView, reduceMotion, step]);

  const shown = reduceMotion ? DECODE_ROWS.length : step;

  return (
    <MotionConfig reducedMotion="user">
      <section
        aria-labelledby="decode-heading"
        className="relative isolate flex min-h-[88svh] items-center overflow-hidden px-5 py-24 md:px-8"
      >
        <DecodeLight />
        <div
          ref={panelRef}
          className={cn(
            FROSTED_PANEL,
            'mx-auto grid w-full max-w-5xl gap-10 rounded-3xl p-6 sm:p-10 md:grid-cols-[1fr_1.15fr] md:gap-14 md:p-14',
          )}
        >
          <div className="flex flex-col justify-center">
            <Eyebrow>Safety decode</Eyebrow>
            <h2
              id="decode-heading"
              className="mt-4 text-3xl leading-[1.1] font-light tracking-[-0.03em] text-balance text-foreground md:text-5xl"
            >
              Before you sign, Reiy decodes the token.
            </h2>
            <p className="mt-5 max-w-[44ch] text-base leading-relaxed text-muted-foreground">
              Every order waits for a live <Key>Token-2022</Key> read. A <Key>paused</Key> mint or a{' '}
              <Key>multiplier change</Key> blocks it; issuer powers are shown.
            </p>
          </div>
          <div className="flex flex-col justify-center">
            <p className="font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase">
              Sample read · Token-2022
            </p>
            <dl className="mt-4 divide-y divide-foreground/10 border-y border-foreground/10">
              {DECODE_ROWS.map((row, index) => (
                <DecodeRowView
                  key={row.label}
                  row={row}
                  revealed={index < shown}
                  instant={reduceMotion}
                />
              ))}
            </dl>
          </div>
        </div>
      </section>
    </MotionConfig>
  );
}

function DecodeRowView({
  row,
  revealed,
  instant,
}: {
  row: DecodeRow;
  revealed: boolean;
  instant: boolean;
}) {
  const tone = TONE[row.tone];
  const revealDelayMs = Math.max(16, Math.round(520 / row.value.length));

  return (
    <motion.div
      data-testid="decode-row"
      data-revealed={revealed}
      className="flex flex-col gap-1.5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
      initial={false}
      animate={{ opacity: revealed ? 1 : 0.4 }}
      transition={{ duration: instant ? 0 : 0.3, ease: EASE_OUT }}
    >
      <dt className="shrink-0 font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase">
        {row.label}
      </dt>
      {/* Values sit flush right; a value that wraps stays right-aligned beside its icon. */}
      <dd
        className={cn(
          'flex items-start gap-2 font-mono text-sm sm:justify-end sm:text-right',
          tone.className,
        )}
      >
        <tone.Icon
          aria-hidden="true"
          className={cn(
            'mt-0.5 size-4 shrink-0 transition-opacity duration-300',
            !revealed && 'opacity-0',
          )}
        />
        {/* What assistive tech reads, whatever the animation is doing. */}
        <span className="sr-only">
          {tone.srPrefix} {row.value}
        </span>
        <span aria-hidden="true" data-testid="decode-visual">
          {!revealed ? (
            <span className="text-muted-foreground">
              {'·'.repeat(Math.min(row.value.length, 12))}
            </span>
          ) : instant ? (
            row.value
          ) : (
            <EncryptedText
              text={row.value}
              revealDelayMs={revealDelayMs}
              flipDelayMs={40}
              charset="ABCDEF0123456789#%&*+=<>/"
              encryptedClassName="text-muted-foreground"
            />
          )}
        </span>
      </dd>
    </motion.div>
  );
}

/** Shaped steel light behind the panel (radial key light, a conic sweep, a low counter light). */
function DecodeLight() {
  return (
    <div
      aria-hidden="true"
      // Faded at the top and bottom so the light has no edge where the section ends.
      className="pointer-events-none absolute inset-0 -z-10 mask-[linear-gradient(to_bottom,transparent,black_22%,black_78%,transparent)]"
    >
      <div className="absolute inset-0 bg-[radial-gradient(55%_50%_at_25%_30%,color-mix(in_oklab,var(--glow)_16%,transparent),color-mix(in_oklab,var(--glow)_4%,transparent)_50%,transparent_75%)]" />
      <div className="absolute inset-0 bg-[conic-gradient(from_200deg_at_100%_0%,transparent_0deg,color-mix(in_oklab,var(--glow)_10%,transparent)_18deg,transparent_38deg,transparent_60deg,color-mix(in_oklab,var(--glow)_7%,transparent)_76deg,transparent_98deg)] mask-[radial-gradient(110%_90%_at_100%_0%,black,transparent_80%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(60%_40%_at_85%_100%,color-mix(in_oklab,var(--glow)_10%,transparent),transparent_70%)]" />
      <div className="absolute inset-x-[-30%] top-[70%] h-[110%] rounded-[50%] bg-[radial-gradient(closest-side,transparent_93%,color-mix(in_oklab,var(--foreground)_7%,transparent)_97%,transparent)]" />
    </div>
  );
}
