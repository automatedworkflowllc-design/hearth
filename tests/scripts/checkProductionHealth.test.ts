import { describe, expect, it } from 'vitest';
// @ts-expect-error Plain ESM so the workflows can invoke the script directly.
import { healthVerdict } from '../../scripts/check-production.mjs';

/**
 * check-production.mjs is run by all four refresh workflows AND the standalone
 * monitor, and until now it had no test of any kind.
 *
 * The behaviour pinned here is the 2026-09-07 cascade: USDA was stale, so the
 * HRSA refresh -- which had just imported 19,059 rows perfectly -- failed too,
 * and the Actions list said "refresh-hrsa failed". These cases exist so a future
 * edit cannot quietly restore the blanket check, and equally cannot loosen it
 * into a gate that never goes red.
 */

/** Shape mirrors the worker's /health payload (worker/src/index.ts). */
function health({
  servable = true,
  ok = true,
  staleSources = [] as string[],
  imports = [
    { source: 'HRSA', ageHours: 3.8, maxAgeHours: 336, completedAt: '2026-09-07T15:12:25.461Z' },
    { source: 'USDA SUN Meals', ageHours: 0, maxAgeHours: 336, completedAt: '2026-09-07T19:00:53.670Z' },
    { source: 'SAMHSA', ageHours: 150, maxAgeHours: 1080, completedAt: '2026-09-01T11:40:14.123Z' },
  ],
} = {}) {
  return {
    ok,
    data: { servable, activeResources: 44_643, zipCentroids: 33_791, staleSources, imports },
  };
}

describe('healthVerdict', () => {
  it('passes a fully healthy payload for the monitor and for a refresh', () => {
    // Case 0 control. Without it, every "detects X" case below could be passing
    // on a verdict that fails everything.
    expect(healthVerdict(health(), null)).toEqual({ fatal: [], warnings: [] });
    expect(healthVerdict(health(), 'HRSA')).toEqual({ fatal: [], warnings: [] });
  });

  describe('the 2026-09-07 cascade', () => {
    const usdaLate = health({
      ok: false,
      staleSources: ['USDA SUN Meals'],
      imports: [
        { source: 'HRSA', ageHours: 3.8, maxAgeHours: 336, completedAt: '2026-09-07T15:12:25.461Z' },
        { source: 'USDA SUN Meals', ageHours: 388.2, maxAgeHours: 336, completedAt: '2026-08-22T10:59:16.923Z' },
      ],
    });

    it('no longer fails the HRSA refresh for USDA being late', () => {
      const v = healthVerdict(usdaLate, 'HRSA');
      expect(v.fatal).toEqual([]);
      expect(v.warnings).toHaveLength(1);
      expect(v.warnings[0]).toMatch(/USDA SUN Meals/);
      expect(v.warnings[0]).toMatch(/388\.2h old/);
    });

    it('STILL fails the monitor, which owns that question', () => {
      const v = healthVerdict(usdaLate, null);
      expect(v.fatal).toHaveLength(1);
      expect(v.fatal[0]).toMatch(/USDA SUN Meals/);
    });

    it('STILL fails the USDA refresh itself — "did my refresh land?"', () => {
      const v = healthVerdict(usdaLate, 'USDA SUN Meals');
      expect(v.fatal).toHaveLength(1);
      expect(v.fatal[0]).toMatch(/did not produce fresh data/);
      expect(v.warnings).toEqual([]);
    });
  });

  it('fails any caller when the directory cannot serve, refresh or not', () => {
    const dead = health({ ok: false, servable: false });
    expect(healthVerdict(dead, null).fatal[0]).toMatch(/not servable/);
    expect(healthVerdict(dead, 'HRSA').fatal[0]).toMatch(/not servable/);
  });

  it('fails a refresh whose own source has no import row at all', () => {
    // `fresh` can be false with no row marked false: an expected source that has
    // never imported appears only in staleSources.
    const missing = health({
      ok: false,
      staleSources: ['EPA / Hunger Free America'],
      imports: [
        { source: 'HRSA', ageHours: 3.8, maxAgeHours: 336, completedAt: '2026-09-07T15:12:25.461Z' },
      ],
    });
    expect(healthVerdict(missing, 'EPA / Hunger Free America').fatal[0]).toMatch(/did not land/);
    // ...and for a different refresh it is someone else's problem, named as such.
    expect(healthVerdict(missing, 'HRSA').warnings[0]).toMatch(/has never imported/);
  });

  it('refuses to pass an ok:false it cannot explain, rather than going quiet', () => {
    // If the worker grows a third reason for ok:false, this function has drifted
    // and must fail loudly instead of silently approving.
    const unexplained = health({ ok: false });
    const v = healthVerdict(unexplained, 'HRSA');
    expect(v.fatal).toHaveLength(1);
    expect(v.fatal[0]).toMatch(/does not model/);
  });

  it('reports every late source, not just the first', () => {
    const two = health({
      ok: false,
      staleSources: ['USDA SUN Meals', 'SAMHSA'],
    });
    expect(healthVerdict(two, null).fatal).toHaveLength(2);
    expect(healthVerdict(two, 'HRSA').warnings).toHaveLength(2);
  });

  it('fails on a payload with no data block', () => {
    expect(healthVerdict({ ok: true }, null).fatal[0]).toMatch(/no data block/);
  });
});
