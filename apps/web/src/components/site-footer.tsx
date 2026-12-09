import { CoinGeckoAttribution } from './coingecko-attribution';

export function SiteFooter() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-5 py-8 md:flex-row md:items-center md:justify-between md:px-8">
        <CoinGeckoAttribution />
        <p className="text-xs text-muted-foreground">
          Not available to US persons. Prices can move before you sign.
        </p>
      </div>
    </footer>
  );
}
