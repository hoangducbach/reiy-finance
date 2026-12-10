import { describe, expect, it } from 'vitest';
import { deckViewQuery, parseDeckView } from './view';

describe('parseDeckView', () => {
  it('reads known views and defaults to commands', () => {
    expect(parseDeckView('markets')).toBe('markets');
    expect(parseDeckView('globe')).toBe('globe');
    expect(parseDeckView(null)).toBe('commands');
    expect(parseDeckView('nope')).toBe('commands');
  });
});

describe('deckViewQuery', () => {
  it('sets the view, drops it for the default and keeps the other params', () => {
    const current = new URLSearchParams('asset=nvidia&mint=abc');
    expect(deckViewQuery(current, 'markets')).toBe('?asset=nvidia&mint=abc&view=markets');
    expect(deckViewQuery(new URLSearchParams('view=globe'), 'commands')).toBe('');
  });
});
