import { describe, expect, it } from 'vitest';
// @ts-expect-error Plain ESM so both the monitor script and the refresh workflow can import it.
import { OFF_PEAK_FLOOR, PEAK_FLOOR, isPeakSummerMeals, summerMealsFloor } from '../../scripts/lib/summer-meals-season.mjs';

/**
 * These pin the dates that actually broke production, not round numbers.
 *
 * On 2026-08-29 the refresh workflow refused to publish ("only 965 sites active
 * during summer") and the production monitor then failed every scheduled run.
 * Both were reading correct data: SUN Meals sites close on their own end dates,
 * and the count had gone 5,331 (Aug 19) -> 2,107 (Aug 23) -> 924 (Aug 30).
 */
const d = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe('summer meals season', () => {
  it('treats midsummer as peak, when a low count really is a broken feed', () => {
    expect(isPeakSummerMeals(d('2026-06-01'))).toBe(true);
    expect(isPeakSummerMeals(d('2026-07-04'))).toBe(true);
    expect(isPeakSummerMeals(d('2026-08-15'))).toBe(true);
  });

  it('does NOT treat late August as peak — the dates that broke production', () => {
    // The refresh gate died on this date with 965 sites.
    expect(isPeakSummerMeals(d('2026-08-29'))).toBe(false);
    // The monitor was still failing here with 924.
    expect(isPeakSummerMeals(d('2026-08-30'))).toBe(false);
    // First day past the window.
    expect(isPeakSummerMeals(d('2026-08-16'))).toBe(false);
  });

  it('is out of season outside June-August at all', () => {
    expect(isPeakSummerMeals(d('2026-01-15'))).toBe(false);
    expect(isPeakSummerMeals(d('2026-05-31'))).toBe(false);
    expect(isPeakSummerMeals(d('2026-09-01'))).toBe(false);
    expect(isPeakSummerMeals(d('2026-12-25'))).toBe(false);
  });

  it('demands a national footprint in peak season', () => {
    expect(summerMealsFloor(d('2026-07-04'))).toBe(PEAK_FLOOR);
    // The live numbers: 924 would have failed in July, correctly.
    expect(924 >= summerMealsFloor(d('2026-07-04'))).toBe(false);
  });

  it('still demands the source EXISTS off-season, so a dead feed is caught', () => {
    // This is the half a naive "switch the guard off" fix would have lost:
    // the old rule asserted NOTHING from September to May.
    expect(summerMealsFloor(d('2026-08-30'))).toBe(OFF_PEAK_FLOOR);
    expect(924 >= summerMealsFloor(d('2026-08-30'))).toBe(true);
    expect(0 >= summerMealsFloor(d('2026-08-30'))).toBe(false);
    expect(0 >= summerMealsFloor(d('2026-01-15'))).toBe(false);
  });
});
