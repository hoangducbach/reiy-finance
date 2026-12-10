import { cn } from '@/lib/utils';

export const COINGECKO_API_URL = 'https://www.coingecko.com/en/api';
export const GECKOTERMINAL_URL = 'https://www.geckoterminal.com';

/**
 * "Powered by CoinGecko API" and the GeckoTerminal link. Shown once, in the site footer, which is
 * on every page (AGENTS.md invariant 6). The GeckoTerminal mark is a text link until the logo
 * asset lands.
 */
export function CoinGeckoAttribution({
  className,
  text = 'Powered by CoinGecko API',
}: {
  className?: string;
  /** The `attribution` string from the BFF response, when there is one. */
  text?: string | null;
}) {
  return (
    <p
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground',
        className,
      )}
    >
      <a
        href={COINGECKO_API_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {text || 'Powered by CoinGecko API'}
      </a>
      <span aria-hidden="true">·</span>
      <a
        href={GECKOTERMINAL_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        GeckoTerminal
      </a>
    </p>
  );
}
