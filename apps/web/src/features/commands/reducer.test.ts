import { describe, expect, it } from 'vitest';
import { commandFeedReducer, initialCommandFeedState, type CommandFeedState } from './reducer';
import { makeCommand } from './testing';

const a = makeCommand({ id: 'a', title: 'A' });
const b = makeCommand({ id: 'b', title: 'B' });
const c = makeCommand({ id: 'c', title: 'C' });

function ids(state: CommandFeedState): string[] {
  return state.commands.map((command) => command.id);
}

function loaded(...commands: ReturnType<typeof makeCommand>[]): CommandFeedState {
  return commandFeedReducer(initialCommandFeedState, { type: 'snapshot', commands });
}

describe('commandFeedReducer', () => {
  it('starts empty and not loaded', () => {
    expect(initialCommandFeedState).toEqual({ loaded: false, commands: [], attribution: null });
  });

  describe('snapshot', () => {
    it('replaces the list in server order and marks the feed loaded', () => {
      const state = commandFeedReducer(initialCommandFeedState, {
        type: 'snapshot',
        commands: [b, a],
        attribution: 'Powered by CoinGecko API',
      });

      expect(state.loaded).toBe(true);
      expect(ids(state)).toEqual(['b', 'a']);
      expect(state.attribution).toBe('Powered by CoinGecko API');
    });

    it('marks an empty snapshot as loaded', () => {
      const state = loaded();
      expect(state.loaded).toBe(true);
      expect(state.commands).toEqual([]);
    });

    it('drops what an earlier connection held', () => {
      const state = commandFeedReducer(loaded(a, b), { type: 'snapshot', commands: [c] });
      expect(ids(state)).toEqual(['c']);
    });

    it('keeps the last attribution when a snapshot has none', () => {
      const first = commandFeedReducer(initialCommandFeedState, {
        type: 'snapshot',
        commands: [],
        attribution: 'Powered by CoinGecko API',
      });
      const second = commandFeedReducer(first, { type: 'snapshot', commands: [a] });
      expect(second.attribution).toBe('Powered by CoinGecko API');
    });

    it('caps the list at five and removes duplicate ids', () => {
      const many = ['1', '2', '2', '3', '4', '5', '6'].map((id) => makeCommand({ id }));
      expect(ids(loaded(...many))).toEqual(['1', '2', '3', '4', '5']);
    });
  });

  describe('upsert', () => {
    it('replaces a known command in place, keeping its position', () => {
      const changed = makeCommand({ id: 'b', title: 'B changed' });
      const state = commandFeedReducer(loaded(a, b, c), { type: 'upsert', command: changed });

      expect(ids(state)).toEqual(['a', 'b', 'c']);
      expect(state.commands[1]).toBe(changed);
    });

    it('appends a new command after the ranked ones', () => {
      const state = commandFeedReducer(loaded(a, b), { type: 'upsert', command: c });
      expect(ids(state)).toEqual(['a', 'b', 'c']);
    });

    it('never shows more than five commands', () => {
      const five = ['1', '2', '3', '4', '5'].map((id) => makeCommand({ id }));
      const state = commandFeedReducer(loaded(...five), {
        type: 'upsert',
        command: makeCommand({ id: '6' }),
      });
      expect(ids(state)).toEqual(['1', '2', '3', '4', '5']);
    });

    it('does not mutate the previous state', () => {
      const before = loaded(a, b);
      const snapshot = ids(before);
      commandFeedReducer(before, { type: 'upsert', command: makeCommand({ id: 'a', title: 'X' }) });
      expect(ids(before)).toEqual(snapshot);
      expect(before.commands[0]?.title).toBe('A');
    });
  });

  describe('remove', () => {
    it('removes the command with that id and keeps the order of the rest', () => {
      const state = commandFeedReducer(loaded(a, b, c), { type: 'remove', id: 'b' });
      expect(ids(state)).toEqual(['a', 'c']);
    });

    it('returns the same state for an unknown id', () => {
      const before = loaded(a);
      expect(commandFeedReducer(before, { type: 'remove', id: 'zzz' })).toBe(before);
    });
  });

  it('applies a remove then an upsert as a reorder slot change', () => {
    // A RANKED_OUT removal followed by a new command, as the server sends them.
    let state = loaded(a, b, c);
    state = commandFeedReducer(state, { type: 'remove', id: 'a' });
    state = commandFeedReducer(state, { type: 'upsert', command: makeCommand({ id: 'd' }) });
    expect(ids(state)).toEqual(['b', 'c', 'd']);
  });
});
