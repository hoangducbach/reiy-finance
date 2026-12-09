import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Mono uppercase bracketed label, `[ COMMANDS ]` (design-system.md §3). */
export function SectionLabel({ children, className, ...props }: ComponentProps<'p'>) {
  return (
    <p
      className={cn(
        'font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase',
        className,
      )}
      {...props}
    >
      [ {children} ]
    </p>
  );
}
