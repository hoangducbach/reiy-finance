import type { ReactNode } from 'react';

/**
 * A key term inside landing copy (a command example, an issuer, a protocol): full foreground and
 * medium weight against the muted body text, so a skim picks out what matters.
 */
export function Key({ children }: { children: ReactNode }) {
  return <strong className="font-medium text-foreground">{children}</strong>;
}
