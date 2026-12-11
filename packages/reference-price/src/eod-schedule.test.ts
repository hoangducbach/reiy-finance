import { describe, expect, it } from 'vitest';
import {
  latestPublishedEodDate,
  latestRegularCloseDate,
  nextEodPublishAt,
} from './market-session.js';

// 2026-12-09 is a Wednesday; ET is UTC-5 in December (EST).
describe('nextEodPublishAt', () => {
  it('returns 20:00 ET the same day before the publish time', () => {
    expect(nextEodPublishAt(new Date('2026-12-09T15:00:00Z')).toISOString()).toBe(
      '2026-12-10T01:00:00.000Z',
    );
  });

  it('moves to the next trading day after the publish time', () => {
    expect(nextEodPublishAt(new Date('2026-12-10T02:00:00Z')).toISOString()).toBe(
      '2026-12-11T01:00:00.000Z',
    );
  });

  it('skips the weekend', () => {
    // Friday 2026-12-11 22:00 ET -> Monday 2026-12-14 20:00 ET.
    expect(nextEodPublishAt(new Date('2026-12-12T03:00:00Z')).toISOString()).toBe(
      '2026-12-15T01:00:00.000Z',
    );
  });

  it('skips a full-day holiday', () => {
    // Christmas 2026-12-25 is a Friday holiday: Thursday 21:00 ET -> Monday 2026-12-28 20:00 ET.
    expect(nextEodPublishAt(new Date('2026-12-25T02:00:00Z')).toISOString()).toBe(
      '2026-12-29T01:00:00.000Z',
    );
  });

  it('handles daylight saving time (EDT is UTC-4)', () => {
    expect(nextEodPublishAt(new Date('2026-07-07T15:00:00Z')).toISOString()).toBe(
      '2026-07-08T00:00:00.000Z',
    );
  });

  it('rejects an invalid date', () => {
    expect(() => nextEodPublishAt(new Date('nope'))).toThrow(RangeError);
  });
});

describe('latestPublishedEodDate', () => {
  it('is the previous trading day before 20:00 ET', () => {
    expect(latestPublishedEodDate(new Date('2026-12-09T15:00:00Z'))).toBe('2026-12-08');
  });

  it('is today after 20:00 ET on a trading day', () => {
    expect(latestPublishedEodDate(new Date('2026-12-10T02:00:00Z'))).toBe('2026-12-09');
  });

  it('is Friday over the weekend', () => {
    expect(latestPublishedEodDate(new Date('2026-12-13T15:00:00Z'))).toBe('2026-12-11');
  });

  it('skips a holiday', () => {
    expect(latestPublishedEodDate(new Date('2026-12-26T15:00:00Z'))).toBe('2026-12-24');
  });
});

describe('latestRegularCloseDate', () => {
  it('is the previous trading day while the regular session runs', () => {
    expect(latestRegularCloseDate(new Date('2026-12-09T15:00:00Z'))).toBe('2026-12-08');
  });

  it('is today from 16:00 ET, before the end-of-day bar is published', () => {
    expect(latestRegularCloseDate(new Date('2026-12-09T21:00:00Z'))).toBe('2026-12-09');
  });

  it('is Friday over the weekend', () => {
    expect(latestRegularCloseDate(new Date('2026-12-13T15:00:00Z'))).toBe('2026-12-11');
  });

  it('is today from 13:00 ET on an early-close day', () => {
    expect(latestRegularCloseDate(new Date('2026-12-24T18:30:00Z'))).toBe('2026-12-24');
  });
});
