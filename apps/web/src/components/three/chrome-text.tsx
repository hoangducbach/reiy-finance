import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * The 2D chrome text recipe (design-system.md §2.3) in Tailwind utilities and tokens: a bright
 * top, a dark horizon just under the middle, a lighter base. Its darkest band is below 4.5:1, so
 * use it only for decorative or very large display text, never for body copy.
 */
export const CHROME_TEXT_CLASS =
  'bg-[linear-gradient(180deg,var(--primary)_0%,var(--muted-foreground)_45%,var(--border-strong)_55%,var(--foreground)_100%)] bg-clip-text text-transparent';

export function ChromeText({ className, ...props }: ComponentProps<'span'>) {
  return <span className={cn(CHROME_TEXT_CLASS, className)} {...props} />;
}
