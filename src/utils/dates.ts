/**
 * Directory dates arrive as either a calendar day (`YYYY-MM-DD`, Gainesville demo)
 * or a full ISO timestamp (national Worker rows). Prepending `T00:00:00Z` to a
 * timestamp produces Invalid Date and the UI used to dump the raw string.
 */
export function parseDirectoryDate(value: string, endOfDay = false): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = new Date(endOfDay ? `${trimmed}T23:59:59Z` : `${trimmed}T00:00:00Z`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Calendar day in UTC. Does not claim a clock time. */
export function formatDirectoryDate(value: string): string {
  const parsed = parseDirectoryDate(value);
  if (!parsed) return value;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
}
