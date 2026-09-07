import { pathToFileURL } from 'node:url';
import { isPeakSummerMeals, summerMealsFloor } from './lib/summer-meals-season.mjs';

const SITE_URL =
  process.env.HEARTH_SITE_URL ??
  'https://automatedworkflowllc-design.github.io/hearth/';
const API_URL =
  process.env.HEARTH_API_URL ??
  'https://hearth-directory.automaticworkflowllc.workers.dev';
const SITE_ORIGIN = new URL(SITE_URL).origin;
/* One source for "is a low SUN Meals count a broken feed or just autumn", shared
   with the refresh workflow's safety gate. Both used to hand-roll the same month
   check and both fired on correct data as sites closed for the season -- see
   scripts/lib/summer-meals-season.mjs. */
const summerMealsMinimum = summerMealsFloor(new Date());

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

/* The source THIS run just refreshed, if any. Each refresh workflow sets it; the
   standalone production monitor does not, and so stays strict about everything. */
const REFRESH_SOURCE = process.env.HEARTH_REFRESH_SOURCE?.trim() || null;

/**
 * Decide what a health payload means for the caller that fetched it.
 *
 * WHY THIS IS SCOPED. All four refresh workflows and the monitor run this same
 * script, and every one of them asserted a blanket `health.ok === true`. On
 * 2026-09-07 that made the HRSA refresh fail with USDA's staleness: HRSA imported
 * 19,059 rows perfectly at 15:12 and the run still went red, so the Actions list
 * read "refresh-hrsa failed" for a problem in a different source that HRSA could
 * not have fixed. A red run that names the wrong source is worse than a quiet one,
 * because it sends the next reader after the wrong thing.
 *
 * Decomposing is lossless rather than a weakening: the worker computes
 * `ok = servable && dataFresh` and publishes both halves, so there is no third
 * reason for `ok` to be false. `servable` stays fatal for everyone. Staleness in
 * the caller's OWN source stays fatal -- that is "did my refresh land?". Staleness
 * in someone else's source becomes a loud warning for a refresh run, and remains
 * fatal for the monitor, which runs every 6 hours precisely to own that question.
 *
 * @param {object} health parsed /health payload
 * @param {string|null} refreshSource the source this run refreshed, or null for the monitor
 * @returns {{fatal: string[], warnings: string[]}}
 */
export function healthVerdict(health, refreshSource = null) {
  const fatal = [];
  const warnings = [];
  const data = health?.data;
  const rows = Array.isArray(data?.imports) ? data.imports : [];

  if (!data) {
    return { fatal: ['Health endpoint returned no data block.'], warnings };
  }
  /* Can the directory answer a search at all? Never downgraded for anyone. */
  if (data.servable !== true) {
    fatal.push(
      `Directory is not servable: ${data.activeResources ?? 'unknown'} active resources, ` +
        `${data.zipCentroids ?? 'unknown'} ZIP centroids, ${rows.length} import rows.`,
    );
  }

  const describe = (name) => {
    const row = rows.find((r) => r && r.source === name);
    if (!row) return `${name} (has never imported)`;
    return `${name} (${row.ageHours}h old, window ${row.maxAgeHours ?? 'n/a'}h, last ${row.completedAt})`;
  };
  /* staleSources, not a scan of imports: it also names EXPECTED sources that have
     no import row at all, which is why `fresh` can be false with no row false. */
  const stale = Array.isArray(data.staleSources) ? data.staleSources : [];

  if (refreshSource) {
    if (!rows.some((r) => r && r.source === refreshSource)) {
      fatal.push(`No import row for ${refreshSource}, so this refresh did not land.`);
    } else if (stale.includes(refreshSource)) {
      fatal.push(`This refresh did not produce fresh data. Late: ${describe(refreshSource)}.`);
    }
  }
  for (const name of stale) {
    if (refreshSource && name === refreshSource) continue; // already fatal above
    const detail = describe(name);
    if (refreshSource) {
      warnings.push(
        `A different source is late and this refresh cannot fix it: ${detail}. ` +
          `The production monitor fails on this every 6 hours.`,
      );
    } else {
      fatal.push(`Directory health endpoint reported a degraded state. Late: ${detail}.`);
    }
  }
  /* Belt and braces: if `ok` is false and nothing above explains it, the worker
     grew a third failure reason and this function has drifted. Fail rather than
     pass silently -- a check that cannot go red is the thing this repo keeps
     paying for. */
  if (health?.ok !== true && fatal.length === 0 && warnings.length === 0) {
    fatal.push(
      'Health endpoint reported ok:false for a reason this check does not model. ' +
        'Inspect /health directly.',
    );
  }
  return { fatal, warnings };
}

async function fetchWithTimeout(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(15_000),
  });
  return response;
}

async function readJson(response, label) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} returned invalid JSON (HTTP ${response.status}).`);
  }
}

async function checkSite() {
  const response = await fetchWithTimeout(SITE_URL);
  const html = await response.text();

  ensure(response.status === 200, `Public site returned HTTP ${response.status}.`);
  ensure(
    html.includes('<title>Hearth — Find support near you</title>'),
    'Public site did not contain the expected Hearth title.',
  );

  return { status: response.status, url: response.url };
}

async function checkHealth() {
  const response = await fetchWithTimeout(`${API_URL}/health`, {
    headers: { Origin: SITE_ORIGIN },
  });
  const health = await readJson(response, 'Health endpoint');

  // A stale source returns 200 with ok:false, so this still fails the run -- but
  // the failure says WHICH source is late and by how much. The old message was
  // "Health endpoint returned HTTP 503", which reads as an outage and was wrong:
  // the directory was serving every one of its resources at the time.
  ensure(response.status === 200, `Health endpoint returned HTTP ${response.status}.`);

  const verdict = healthVerdict(health, REFRESH_SOURCE);
  // Warnings are printed as GitHub annotations so another source's staleness is
  // visible on the run rather than merely absent from it.
  for (const warning of verdict.warnings) console.log(`::warning::${warning}`);
  ensure(verdict.fatal.length === 0, verdict.fatal.join(' '));

  ensure(
    health.data?.activeResources >= 30_000,
    `Active resource count is unexpectedly low: ${health.data?.activeResources ?? 'missing'}.`,
  );
  ensure(
    health.data?.zipCentroids >= 30_000,
    `ZIP centroid count is unexpectedly low: ${health.data?.zipCentroids ?? 'missing'}.`,
  );
  /* `data.fresh` is deliberately NOT asserted here. It is the same question
     healthVerdict already answered per-source, and asserting it again unscoped
     would re-create the exact cascade this file was changed to stop -- a blanket
     freshness check reds a refresh run for a source it does not own. Per-source
     counts below stay strict for everyone. */
  ensure(
    health.data?.sources?.HRSA >= 15_000,
    `HRSA resource count is unexpectedly low: ${health.data?.sources?.HRSA ?? 'missing'}.`,
  );
  ensure(
    health.data?.sources?.SAMHSA >= 15_000,
    `SAMHSA resource count is unexpectedly low: ${health.data?.sources?.SAMHSA ?? 'missing'}.`,
  );
  ensure(
    health.data?.sources?.['EPA / Hunger Free America'] >= 4_000,
    `EPA / Hunger Free America resource count is unexpectedly low: ${
      health.data?.sources?.['EPA / Hunger Free America'] ?? 'missing'
    }.`,
  );
  /* Checked in EVERY month now, not only June-August. Off-season the floor is 1
     rather than nothing at all, so a dead import is still caught between
     September and May -- which the old seasonal skip could not do. */
  ensure(
    health.data?.sources?.['USDA SUN Meals'] >= summerMealsMinimum,
    `Current USDA SUN Meals count is unexpectedly low: ${
      health.data?.sources?.['USDA SUN Meals'] ?? 'missing'
    } (minimum ${summerMealsMinimum} for this date).`,
  );
  ensure(
    response.headers.get('access-control-allow-origin') === SITE_ORIGIN,
    'Health endpoint returned an unexpected CORS origin.',
  );

  return health;
}

async function checkBehavioralHealthSearch() {
  const searchUrl = new URL('/v1/resources/search', API_URL);
  searchUrl.search = new URLSearchParams({
    need: 'mental-health',
    sort: 'distance',
    zip: '10001',
    limit: '5',
    probe: String(Date.now()),
  }).toString();

  const response = await fetchWithTimeout(searchUrl, {
    headers: { Origin: SITE_ORIGIN },
  });
  const result = await readJson(response, 'Behavioral-health search endpoint');

  ensure(
    response.status === 200,
    `Behavioral-health search returned HTTP ${response.status}.`,
  );
  ensure(result.total > 0, 'Known-good behavioral-health search returned no resources.');
  ensure(
    result.resources?.every(
      (resource) =>
        resource.tags?.includes('mental health') &&
        resource.review?.sources?.some((source) => source.name === 'SAMHSA'),
    ),
    'Mental-health filter returned a resource outside the requested need.',
  );

  return {
    status: response.status,
    total: result.total,
    returned: result.resources.length,
    firstResource: result.resources[0]?.name,
    firstDistanceMiles: result.resources[0]?.distanceMiles,
  };
}

async function checkNeedFilters() {
  const cases = [
    {
      need: 'food-assistance',
      matches: (resource) =>
        resource.category === 'food' &&
        resource.review?.sources?.some(
          (source) => source.name === 'EPA / Hunger Free America',
        ),
    },
    /* Unlike the count floor, this one is genuinely seasonal: it drives a live
       search and off-season there may legitimately be too few open sites near
       the probe ZIP to guarantee a match. Same corrected window, so it stops
       demanding summer results while sites are closing. */
    ...(isPeakSummerMeals(new Date())
      ? [
          {
            need: 'summer-meals',
            matches: (resource) =>
              resource.category === 'food' &&
              resource.review?.sources?.some((source) => source.name === 'USDA SUN Meals'),
          },
        ]
      : []),
    {
      need: 'medical-care',
      matches: (resource) =>
        resource.review?.sources?.some((source) => source.name === 'HRSA'),
    },
    {
      need: 'substance-use',
      matches: (resource) => resource.tags?.includes('substance use treatment'),
    },
    {
      need: 'detox',
      matches: (resource) => resource.tags?.includes('detoxification'),
    },
  ];

  return Promise.all(
    cases.map(async ({ need, matches }) => {
      const searchUrl = new URL('/v1/resources/search', API_URL);
      searchUrl.search = new URLSearchParams({
        need,
        sort: 'distance',
        zip: '10001',
        limit: '5',
        probe: String(Date.now()),
      }).toString();
      const response = await fetchWithTimeout(searchUrl, {
        headers: { Origin: SITE_ORIGIN },
      });
      const result = await readJson(response, `${need} search endpoint`);
      ensure(response.status === 200, `${need} search returned HTTP ${response.status}.`);
      ensure(result.total > 0, `${need} search returned no resources.`);
      ensure(
        result.resources?.every(matches),
        `${need} search returned a resource outside the requested need.`,
      );
      return {
        need,
        total: result.total,
        returned: result.resources.length,
        firstResource: result.resources[0]?.name,
      };
    }),
  );
}

async function checkSearch() {
  const searchUrl = new URL('/v1/resources/search', API_URL);
  searchUrl.search = new URLSearchParams({
    sort: 'distance',
    zip: '32601',
    limit: '5',
  }).toString();

  const response = await fetchWithTimeout(searchUrl, {
    headers: { Origin: SITE_ORIGIN },
  });
  const result = await readJson(response, 'Search endpoint');

  ensure(response.status === 200, `Search endpoint returned HTTP ${response.status}.`);
  ensure(result.total > 0, 'Known-good ZIP search returned no resources.');
  ensure(result.resources?.length > 0, 'Known-good ZIP search returned an empty page.');
  ensure(
    result.resources.every(
      (resource) =>
        typeof resource.distanceMiles === 'number' &&
        Number.isFinite(resource.distanceMiles),
    ),
    'Distance search returned a resource without a valid distance.',
  );
  ensure(
    response.headers.get('access-control-allow-origin') === SITE_ORIGIN,
    'Search endpoint returned an unexpected CORS origin.',
  );

  return {
    status: response.status,
    total: result.total,
    returned: result.resources.length,
    firstResource: result.resources[0]?.name,
    firstDistanceMiles: result.resources[0]?.distanceMiles,
  };
}

async function checkInvalidInput() {
  const response = await fetchWithTimeout(
    `${API_URL}/v1/resources/search?lat=999&lng=0`,
    { headers: { Origin: SITE_ORIGIN } },
  );
  const result = await readJson(response, 'Invalid-input check');

  ensure(response.status === 400, `Invalid coordinates returned HTTP ${response.status}.`);
  ensure(result.error === 'Invalid latitude.', 'Invalid coordinates returned the wrong error.');

  return { status: response.status, error: result.error };
}

/* Only run the live production check when this file is EXECUTED. It used to run
   at import, so `import { healthVerdict }` in a test fired real network calls
   against production -- the same shape as the USDA gate, and the reason that gate
   moved out of YAML. pathToFileURL, not a hand-built `file://` string: on Windows
   a bare drive letter parses as a URL host. */
const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const startedAt = Date.now();
  const [site, health, search, behavioralHealthSearch, needFilters, invalidInput] = await Promise.all([
    checkSite(),
    checkHealth(),
    checkSearch(),
    checkBehavioralHealthSearch(),
    checkNeedFilters(),
    checkInvalidInput(),
  ]);

  console.log(
    JSON.stringify(
      {
        ok: true,
        checkedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAt,
        site,
        directory: {
          activeResources: health.data.activeResources,
          zipCentroids: health.data.zipCentroids,
          latestImport: health.data.latestImport,
        },
        search,
        behavioralHealthSearch,
        needFilters,
        invalidInput,
      },
      null,
      2,
    ),
  );
}
