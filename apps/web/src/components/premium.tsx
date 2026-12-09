import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { formatPct } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Signed premium vs the NYSE close, with an arrow so the colour is never the only signal. */
export function Premium({ value, suffix = 'vs close' }: { value: number | null; suffix?: string }) {
  if (value === null) return <span>{suffix ? `— ${suffix}` : '—'}</span>;
  const rounded = Math.round(value * 10) / 10;
  const Icon = rounded < 0 ? ArrowDownRight : rounded > 0 ? ArrowUpRight : null;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 tabular-nums',
        rounded < 0 && 'text-negative',
        rounded > 0 && 'text-positive',
      )}
    >
      {Icon ? <Icon aria-hidden="true" className="size-3.5" /> : null}
      {formatPct(value)}
      {suffix ? <span className="ml-1 text-muted-foreground">{suffix}</span> : null}
    </span>
  );
}
