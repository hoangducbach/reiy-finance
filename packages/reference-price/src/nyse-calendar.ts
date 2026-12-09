/**
 * NYSE/NASDAQ calendar exceptions, keyed by the America/New_York calendar date
 * (YYYY-MM-DD).
 *
 * Source: NYSE Group "2026, 2027 and 2028 Holiday and Early Closings Calendar"
 * (press release, 23 Dec 2025) and https://www.nyse.com/markets/hours-calendars.
 * Extend these tables every year; dates outside them only get weekend handling.
 */

/** Full-day market closures. */
export const NYSE_FULL_DAY_HOLIDAYS: ReadonlyMap<string, string> = new Map([
  ['2026-01-01', "New Year's Day"],
  ['2026-01-19', 'Martin Luther King, Jr. Day'],
  ['2026-02-16', "Washington's Birthday"],
  ['2026-04-03', 'Good Friday'],
  ['2026-05-25', 'Memorial Day'],
  ['2026-06-19', 'Juneteenth National Independence Day'],
  ['2026-07-03', 'Independence Day (observed)'],
  ['2026-09-07', 'Labor Day'],
  ['2026-11-26', 'Thanksgiving Day'],
  ['2026-12-25', 'Christmas Day'],
  ['2027-01-01', "New Year's Day"],
  ['2027-01-18', 'Martin Luther King, Jr. Day'],
  ['2027-02-15', "Washington's Birthday"],
  ['2027-03-26', 'Good Friday'],
  ['2027-05-31', 'Memorial Day'],
  ['2027-06-18', 'Juneteenth National Independence Day (observed)'],
  ['2027-07-05', 'Independence Day (observed)'],
  ['2027-09-06', 'Labor Day'],
  ['2027-11-25', 'Thanksgiving Day'],
  ['2027-12-24', 'Christmas Day (observed)'],
]);

/**
 * Early-close days: the regular session ends at 13:00 ET and the late
 * (after-hours) session on NYSE Arca and affiliated venues ends at 17:00 ET.
 */
export const NYSE_EARLY_CLOSES: ReadonlyMap<string, string> = new Map([
  ['2026-11-27', 'Day after Thanksgiving'],
  ['2026-12-24', 'Christmas Eve'],
  ['2027-11-26', 'Day after Thanksgiving'],
]);
