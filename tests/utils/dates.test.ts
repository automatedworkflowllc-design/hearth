import { describe, expect, it } from 'vitest';
import { formatDirectoryDate, parseDirectoryDate } from '../../src/utils/dates';

describe('directory date parsing', () => {
  it('formats a date-only value as a UTC calendar day', () => {
    expect(formatDirectoryDate('2026-08-01')).toBe('Aug 1, 2026');
  });

  it('formats a national ISO timestamp as the same calendar day, not the raw string', () => {
    expect(formatDirectoryDate('2026-08-01T15:37:42.285Z')).toBe('Aug 1, 2026');
    expect(formatDirectoryDate('2026-08-01T15:37:42.285Z')).not.toMatch(/T15:37/);
  });

  it('treats a date-only due date as the end of that UTC day', () => {
    const due = parseDirectoryDate('2026-08-01', true);
    expect(due?.toISOString()).toBe('2026-08-01T23:59:59.000Z');
  });

  it('keeps an already-complete timestamp instead of appending another time suffix', () => {
    const due = parseDirectoryDate('2026-08-01T23:59:59.999Z', true);
    expect(due?.toISOString()).toBe('2026-08-01T23:59:59.999Z');
  });
});
