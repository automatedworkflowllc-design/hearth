/**
 * When is a low USDA SUN Meals count a BROKEN FEED, and when is it just autumn?
 *
 * SUN Meals is a seasonal programme: sites open for the summer and close on
 * their own published end dates. The count therefore falls to near zero every
 * year on purpose. Two separate guards used to answer this question with the
 * same hand-written month check -- `month >= 6 && month <= 8` plus a floor of
 * 1,000 -- one inlined in the refresh workflow and one in the production
 * monitor. They agreed only by having been written together.
 *
 * That window was wrong at its own right-hand edge. Measured on production:
 *   2026-08-19  5,331 sites
 *   2026-08-23  2,107
 *   2026-08-30    924
 * An 83% decline over eleven days, entirely from sites reaching their end
 * dates. Both guards fired on that correct data: the Saturday refresh refused
 * to publish ("only 965 sites active during summer") and the monitor failed
 * every run from 2026-08-29 onward. Six red alerts in two days about a
 * directory that was serving all 45,432 of its resources perfectly well.
 *
 * A monitor that cries wolf on a schedule is one nobody reads, and this repo
 * has already paid for that once.
 *
 * The fix is not to switch the guard off out of season -- that would let a
 * genuinely dead feed sit unnoticed from September to May. A broken feed and a
 * finished season look different: a break is a COLLAPSE (nothing, or a handful
 * of rows), a season ending is a DECLINE. So:
 *
 *   - during peak season, demand a real national footprint (PEAK_FLOOR), and
 *   - outside it, still demand the source EXISTS and is non-empty,
 *
 * which is strictly stronger than the old rule in the off-season, where it
 * asserted nothing at all.
 */

/** Sites are open in volume from June through mid-August. */
export const PEAK_START_MONTH = 6;
export const PEAK_END_MONTH = 8;
/**
 * Closures are well underway by the third week of August -- on 2026-08-19 the
 * count had already fallen to 5,331 and kept going. Ending the peak window at
 * the 15th keeps the strong floor for the part of the season when a low number
 * really would mean something broke.
 */
export const PEAK_END_DAY = 15;

/** A national programme in full swing is thousands of sites, not hundreds. */
export const PEAK_FLOOR = 1_000;
/**
 * Off-season the programme still has a residual footprint and the table must
 * not be empty; zero or a missing key means the import died, in any month.
 */
export const OFF_PEAK_FLOOR = 1;

/**
 * @param {Date} date
 * @returns {boolean} true while a low count would indicate a broken feed
 */
export function isPeakSummerMeals(date) {
  const month = date.getUTCMonth() + 1;
  if (month < PEAK_START_MONTH || month > PEAK_END_MONTH) return false;
  if (month === PEAK_END_MONTH && date.getUTCDate() > PEAK_END_DAY) return false;
  return true;
}

/**
 * The minimum site count that is not, by itself, evidence of a broken import.
 * @param {Date} date
 * @returns {number}
 */
export function summerMealsFloor(date) {
  return isPeakSummerMeals(date) ? PEAK_FLOOR : OFF_PEAK_FLOOR;
}
