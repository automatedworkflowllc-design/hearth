import { describe, expect, it } from 'vitest';
// @ts-expect-error Plain ESM so the refresh workflow can invoke it directly.
import { gateFailures } from '../../scripts/check-usda-summary.mjs';

/**
 * This gate used to be JavaScript inlined in the refresh workflow's YAML. On
 * 2026-09-05 it failed with ERR_AMBIGUOUS_MODULE_SYNTAX and never parsed, so it
 * never ran — the refresh died, USDA data froze at its 2026-08-22 import, and the
 * health endpoint went ok:false once it aged past its freshness window.
 *
 * Code in YAML cannot be executed locally or tested. These cases exist because it
 * is a real file now.
 */

const GOOD = {
  totalPublished: 51_000,
  imported: 45_000,
  stateCount: 52,
  itemTitle: 'Summer Meals Site Finder 2026',
  asOf: '2026-07-04',
  activeOnAsOf: 30_000,
};

describe('USDA safety gate', () => {
  it('publishes a healthy midsummer summary', () => {
    // Case 0 control: if this ever fails, every "detects X" case below could be
    // passing on a gate that rejects everything.
    expect(gateFailures(GOOD)).toEqual([]);
  });

  it('refuses a published-row count outside the expected band', () => {
    expect(gateFailures({ ...GOOD, totalPublished: 12 })).toHaveLength(1);
    expect(gateFailures({ ...GOOD, totalPublished: 900_000 })).toHaveLength(1);
  });

  it('refuses too few states, which means a partial national pull', () => {
    expect(gateFailures({ ...GOOD, stateCount: 3 })[0]).toMatch(/state\/territory/);
  });

  it('refuses an unexpected upstream app title', () => {
    expect(gateFailures({ ...GOOD, itemTitle: 'Some Other Layer' })[0]).toMatch(/app title/);
  });

  it('applies the PEAK floor midsummer', () => {
    // 924 sites in July really would mean the feed broke.
    const f = gateFailures({ ...GOOD, asOf: '2026-07-04', activeOnAsOf: 924 });
    expect(f.some((m: string) => /sites active/.test(m))).toBe(true);
  });

  it('ACCEPTS the same low count in September — the bug that started all this', () => {
    // The exact shape of the 2026-09-05 run: season over, sites closed, data fine.
    expect(gateFailures({ ...GOOD, asOf: '2026-09-05', activeOnAsOf: 924 })).toEqual([]);
  });

  it('still refuses zero sites in September, so a dead feed is caught off-season', () => {
    const f = gateFailures({ ...GOOD, asOf: '2026-09-05', activeOnAsOf: 0 });
    expect(f.some((m: string) => /sites active/.test(m))).toBe(true);
  });

  it('refuses an unreadable asOf rather than silently skipping the season check', () => {
    expect(gateFailures({ ...GOOD, asOf: 'not-a-date' })[0]).toMatch(/unreadable asOf/);
  });
});
