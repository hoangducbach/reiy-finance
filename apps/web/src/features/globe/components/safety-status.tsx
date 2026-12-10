import { ShieldCheck, ShieldEllipsis, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { GlobeSafetyStatus, GlobeSafetyTone } from '../safety';

const ICON = { ok: ShieldCheck, blocking: TriangleAlert, unknown: ShieldEllipsis } as const;
const ICON_CLASS: Record<GlobeSafetyTone, string> = {
  ok: 'text-positive',
  blocking: 'text-warning',
  unknown: 'text-muted-foreground',
};

/** Icon plus words, so the signal colour is never the only cue (design-system.md §2.2). */
export function SafetyStatus({
  status,
  short = false,
  className,
}: {
  status: GlobeSafetyStatus;
  /** The one-word form, for the list. */
  short?: boolean;
  className?: string;
}) {
  const Icon = ICON[status.tone];
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', className)}>
      <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', ICON_CLASS[status.tone])} />
      <span className={status.tone === 'unknown' ? 'text-muted-foreground' : 'text-foreground'}>
        {short ? status.short : status.text}
      </span>
    </span>
  );
}
