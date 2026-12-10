import type { CommandSeverity } from '@reiy/core';
import { BadgePercent, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export const SEVERITY: Record<
  CommandSeverity,
  { label: string; icon: LucideIcon; text: string; tick: string }
> = {
  opportunity: {
    label: 'Opportunity',
    icon: BadgePercent,
    text: 'text-positive',
    tick: 'bg-positive',
  },
  warning: { label: 'Warning', icon: TriangleAlert, text: 'text-warning', tick: 'bg-warning' },
  info: { label: 'Info', icon: Info, text: 'text-muted-foreground', tick: 'bg-muted-foreground' },
};

/** Icon plus word, in the signal colour: never colour alone (design-system.md §2.2). */
export function SeverityTag({
  severity,
  className,
}: {
  severity: CommandSeverity;
  className?: string;
}) {
  const s = SEVERITY[severity];
  const Icon = s.icon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.14em] uppercase',
        s.text,
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {s.label}
    </span>
  );
}
