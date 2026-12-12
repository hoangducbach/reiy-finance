/** The deck's modes, in the order of the mode switch. `?view=` in the URL; commands is default. */
export const DECK_VIEWS = ['commands', 'markets', 'holdings', 'globe'] as const;
export type DeckView = (typeof DECK_VIEWS)[number];

export const DECK_VIEW_LABELS: Record<DeckView, string> = {
  commands: 'Commands',
  markets: 'Markets',
  holdings: 'Holdings',
  globe: 'Globe',
};

/** Unknown or missing values read as the default view, so a bad link still opens the deck. */
export function parseDeckView(value: string | null | undefined): DeckView {
  return DECK_VIEWS.find((view) => view === value) ?? 'commands';
}

/** The query string for `view`, keeping every other param (the asset sheet's among them). */
export function deckViewQuery(current: URLSearchParams, view: DeckView): string {
  const params = new URLSearchParams(current.toString());
  if (view === 'commands') params.delete('view');
  else params.set('view', view);
  const query = params.toString();
  return query ? `?${query}` : '';
}
