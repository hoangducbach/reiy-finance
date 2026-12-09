import { describe, expect, it } from 'vitest';
import { classifyMarketSession } from './market-session.js';

const at = (iso: string) => new Date(iso);

describe('classifyMarketSession', () => {
  describe('EST weekday (UTC-5), Monday 2026-01-12', () => {
    it.each([
      ['2026-01-12T08:59:59Z', 'CLOSED'], // 03:59:59 ET
      ['2026-01-12T09:00:00Z', 'PRE_MARKET'], // 04:00 ET
      ['2026-01-12T14:29:59Z', 'PRE_MARKET'], // 09:29:59 ET
      ['2026-01-12T14:30:00Z', 'REGULAR'], // 09:30 ET
      ['2026-01-12T20:59:59Z', 'REGULAR'], // 15:59:59 ET
      ['2026-01-12T21:00:00Z', 'AFTER_HOURS'], // 16:00 ET
      ['2026-01-13T00:59:59Z', 'AFTER_HOURS'], // 19:59:59 ET
      ['2026-01-13T01:00:00Z', 'CLOSED'], // 20:00 ET
      ['2026-01-12T05:00:00Z', 'CLOSED'], // 00:00 ET
    ] as const)('%s is %s', (iso, expected) => {
      expect(classifyMarketSession(at(iso))).toBe(expected);
    });
  });

  describe('EDT weekday (UTC-4), Tuesday 2026-07-14', () => {
    it.each([
      ['2026-07-14T07:59:59Z', 'CLOSED'], // 03:59:59 ET
      ['2026-07-14T08:00:00Z', 'PRE_MARKET'], // 04:00 ET
      ['2026-07-14T13:29:59Z', 'PRE_MARKET'], // 09:29:59 ET
      ['2026-07-14T13:30:00Z', 'REGULAR'], // 09:30 ET
      ['2026-07-14T19:59:59Z', 'REGULAR'], // 15:59:59 ET
      ['2026-07-14T20:00:00Z', 'AFTER_HOURS'], // 16:00 ET
      ['2026-07-14T23:59:59Z', 'AFTER_HOURS'], // 19:59:59 ET
      ['2026-07-15T00:00:00Z', 'CLOSED'], // 20:00 ET
    ] as const)('%s is %s', (iso, expected) => {
      expect(classifyMarketSession(at(iso))).toBe(expected);
    });
  });

  describe('DST transitions', () => {
    it('uses EST on the Friday before spring-forward (2026-03-06)', () => {
      expect(classifyMarketSession(at('2026-03-06T13:30:00Z'))).toBe('PRE_MARKET'); // 08:30 EST
      expect(classifyMarketSession(at('2026-03-06T14:30:00Z'))).toBe('REGULAR'); // 09:30 EST
    });

    it('treats the spring-forward Sunday (2026-03-08) as closed', () => {
      expect(classifyMarketSession(at('2026-03-08T07:00:00Z'))).toBe('CLOSED'); // 03:00 EDT
      expect(classifyMarketSession(at('2026-03-08T15:00:00Z'))).toBe('CLOSED');
    });

    it('uses EDT on the Monday after spring-forward (2026-03-09)', () => {
      expect(classifyMarketSession(at('2026-03-09T13:29:59Z'))).toBe('PRE_MARKET'); // 09:29:59 EDT
      expect(classifyMarketSession(at('2026-03-09T13:30:00Z'))).toBe('REGULAR'); // 09:30 EDT
      expect(classifyMarketSession(at('2026-03-09T20:00:00Z'))).toBe('AFTER_HOURS'); // 16:00 EDT
    });

    it('uses EDT on the Friday before fall-back (2026-10-30)', () => {
      expect(classifyMarketSession(at('2026-10-30T13:30:00Z'))).toBe('REGULAR'); // 09:30 EDT
      expect(classifyMarketSession(at('2026-10-31T00:00:00Z'))).toBe('CLOSED'); // 20:00 EDT
    });

    it('treats the fall-back Sunday (2026-11-01) as closed', () => {
      expect(classifyMarketSession(at('2026-11-01T05:30:00Z'))).toBe('CLOSED'); // 01:30 EDT
      expect(classifyMarketSession(at('2026-11-01T06:30:00Z'))).toBe('CLOSED'); // 01:30 EST
    });

    it('uses EST on the Monday after fall-back (2026-11-02)', () => {
      expect(classifyMarketSession(at('2026-11-02T13:30:00Z'))).toBe('PRE_MARKET'); // 08:30 EST
      expect(classifyMarketSession(at('2026-11-02T14:29:59Z'))).toBe('PRE_MARKET'); // 09:29:59 EST
      expect(classifyMarketSession(at('2026-11-02T14:30:00Z'))).toBe('REGULAR'); // 09:30 EST
      expect(classifyMarketSession(at('2026-11-03T00:59:59Z'))).toBe('AFTER_HOURS'); // 19:59:59 EST
      expect(classifyMarketSession(at('2026-11-03T01:00:00Z'))).toBe('CLOSED'); // 20:00 EST
    });
  });

  describe('weekends', () => {
    it.each(['2026-01-10T15:00:00Z', '2026-01-11T15:00:00Z', '2027-06-12T14:00:00Z'])(
      '%s is CLOSED',
      (iso) => {
        expect(classifyMarketSession(at(iso))).toBe('CLOSED');
      },
    );

    it('uses the ET date, not the UTC date, near midnight', () => {
      // Saturday 2026-01-10 00:30 UTC is Friday 19:30 ET (after hours).
      expect(classifyMarketSession(at('2026-01-10T00:30:00Z'))).toBe('AFTER_HOURS');
      // Monday 2026-01-12 03:00 UTC is Sunday 22:00 ET.
      expect(classifyMarketSession(at('2026-01-12T03:00:00Z'))).toBe('CLOSED');
    });
  });

  describe('full-day holidays', () => {
    it.each([
      ['2026-01-19T15:00:00Z', 'Martin Luther King, Jr. Day 2026'],
      ['2026-04-03T14:00:00Z', 'Good Friday 2026'],
      ['2026-07-03T15:00:00Z', 'Independence Day observed 2026'],
      ['2026-11-26T15:00:00Z', 'Thanksgiving 2026'],
      ['2027-03-26T14:00:00Z', 'Good Friday 2027'],
      ['2027-06-18T14:00:00Z', 'Juneteenth observed 2027'],
      ['2027-12-24T15:00:00Z', 'Christmas observed 2027'],
    ])('%s (%s) is CLOSED all day', (iso) => {
      expect(classifyMarketSession(at(iso))).toBe('CLOSED');
    });

    it('closes pre-market and after-hours on a holiday too', () => {
      expect(classifyMarketSession(at('2026-07-03T12:00:00Z'))).toBe('CLOSED'); // 08:00 EDT
      expect(classifyMarketSession(at('2026-07-03T21:00:00Z'))).toBe('CLOSED'); // 17:00 EDT
    });

    it('trades normally the day before a holiday that is not an early close', () => {
      expect(classifyMarketSession(at('2026-07-02T19:30:00Z'))).toBe('REGULAR'); // 15:30 EDT
    });
  });

  describe('early close days (13:00 regular close, 17:00 after-hours close)', () => {
    it.each([
      ['2026-11-27T13:00:00Z', 'PRE_MARKET'], // 08:00 EST
      ['2026-11-27T14:30:00Z', 'REGULAR'], // 09:30 EST
      ['2026-11-27T17:59:59Z', 'REGULAR'], // 12:59:59 EST
      ['2026-11-27T18:00:00Z', 'AFTER_HOURS'], // 13:00 EST
      ['2026-11-27T21:59:59Z', 'AFTER_HOURS'], // 16:59:59 EST
      ['2026-11-27T22:00:00Z', 'CLOSED'], // 17:00 EST
      ['2026-12-24T17:59:59Z', 'REGULAR'], // 12:59:59 EST
      ['2026-12-24T18:00:00Z', 'AFTER_HOURS'], // 13:00 EST
      ['2026-12-24T22:00:00Z', 'CLOSED'], // 17:00 EST
      ['2027-11-26T18:00:00Z', 'AFTER_HOURS'], // 13:00 EST
    ] as const)('%s is %s', (iso, expected) => {
      expect(classifyMarketSession(at(iso))).toBe(expected);
    });
  });

  it('throws on an invalid date', () => {
    expect(() => classifyMarketSession(new Date('not a date'))).toThrow(RangeError);
  });
});
