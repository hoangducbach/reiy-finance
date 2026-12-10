import type { ElementType, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Mono bracketed label over a landing section, `[ WHY REIY ]` (design-system.md §3). The
 * brackets are decoration, so assistive tech reads only the words. Use `as="h2"` when the label
 * is the section's heading.
 */
export function Eyebrow({
  children,
  as: Tag = 'p',
  id,
  className,
}: {
  children: ReactNode;
  as?: ElementType;
  id?: string;
  className?: string;
}) {
  return (
    <Tag
      id={id}
      className={cn(
        'font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase',
        className,
      )}
    >
      <span aria-hidden="true">[ </span>
      {children}
      <span aria-hidden="true"> ]</span>
    </Tag>
  );
}
