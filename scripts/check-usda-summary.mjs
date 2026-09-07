/**
 * The USDA refresh safety gate, as a real script instead of JavaScript inlined in YAML.
 *
 * WHY IT MOVED. It used to be a `node - <<'NODE'` heredoc inside the workflow. On
 * 2026-08-30 a shared season module was introduced and pulled in with
 * `await import(...)`; the surrounding script already used `require('node:fs')`,
 * so Node saw both CommonJS and top-level await and refused to pick a module
 * format:
 *
 *   ERR_AMBIGUOUS_MODULE_SYNTAX: Cannot determine intended module format because
 *   both 'require' and top-level await are present.
 *
 * The script never parsed, so the gate never ran and the Saturday refresh failed
 * outright. USDA data then sat at its 2026-08-22 import until it aged past the
 * 14-day freshness window, flipping the health endpoint to ok:false. The site kept
 * serving throughout, because `servable` is computed separately from `fresh`.
 *
 * Inlined code in YAML cannot be run locally, cannot be linted, and cannot be
 * tested — which is exactly why a syntax-level error reached production. It lives
 * here now so it can be all three.
 *
 * Usage:  node scripts/check-usda-summary.mjs <path-to-summary.json>
 */

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { summerMealsFloor } from './lib/summer-meals-season.mjs';

/** Bounds the upstream layer has to satisfy before anything is published. */
export const PUBLISHED_MIN = 30_000;
export const PUBLISHED_MAX = 100_000;
export const IMPORTED_MIN = 30_000;
export const IMPORTED_MAX = 80_000;
export const STATE_MIN = 45;
export const TITLE_PATTERN = /Summer Meals Site Finder \d{4}/i;

/**
 * @param {object} summary parsed importer summary
 * @param {Date} [asOfOverride] test seam; defaults to the summary's own asOf
 * @returns {string[]} human-readable reasons to refuse. Empty means publish.
 */
export function gateFailures(summary, asOfOverride) {
  const out = [];
  if (!summary || typeof summary !== 'object') {
    return ['USDA safety gate failed: summary was not an object.'];
  }
  if (summary.totalPublished < PUBLISHED_MIN || summary.totalPublished > PUBLISHED_MAX) {
    out.push(`USDA safety gate failed: ${summary.totalPublished} published rows.`);
  }
  if (summary.imported < IMPORTED_MIN || summary.imported > IMPORTED_MAX) {
    out.push(`USDA safety gate failed: ${summary.imported} normalized sites.`);
  }
  if (summary.stateCount < STATE_MIN) {
    out.push(`USDA safety gate failed: only ${summary.stateCount} state/territory codes.`);
  }
  if (!TITLE_PATTERN.test(summary.itemTitle ?? '')) {
    out.push(`USDA safety gate failed: unexpected app title "${summary.itemTitle}".`);
  }
  /* Seasonal floor, shared with the production monitor so the two cannot drift.
     Sites close on their own end dates, so a low count in September is autumn,
     not a broken feed — but it must still be non-zero in every month. */
  const asOf = asOfOverride ?? new Date(String(summary.asOf) + 'T12:00:00Z');
  if (!Number.isNaN(asOf.getTime())) {
    const floor = summerMealsFloor(asOf);
    if (summary.activeOnAsOf < floor) {
      out.push(
        `USDA safety gate failed: only ${summary.activeOnAsOf} sites active on ` +
          `${summary.asOf} (minimum ${floor} for that date).`,
      );
    }
  } else {
    out.push(`USDA safety gate failed: unreadable asOf "${summary.asOf}".`);
  }
  return out;
}

/* Only run when invoked directly, so the test can import the logic without the
   script trying to read a file and exit the process. pathToFileURL, not a
   hand-built `file://` string: on Windows a bare drive letter parses as a URL
   host. The old `|| process.argv[2]` fallback is gone too — it meant any importer
   that happened to be run with an argument would start reading files. */
const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const path = process.argv[2];
  if (!path) {
    console.error('usage: node scripts/check-usda-summary.mjs <summary.json>');
    process.exit(2);
  }
  const summary = JSON.parse(fs.readFileSync(path, 'utf8'));
  const failures = gateFailures(summary);
  if (failures.length) {
    for (const f of failures) console.error(f);
    process.exit(1);
  }
  console.log(JSON.stringify(summary, null, 2));
}
