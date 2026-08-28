import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ResourceCard } from '../../src/components/ResourceCard';
import type { Resource } from '../../src/types';

const resource: Resource = {
  id: 'iso-review',
  name: '90210 Recovery',
  category: 'health',
  description: 'A SAMHSA listing.',
  location: { city: 'Beverly Hills', state: 'CA', zipCode: '90210' },
  contacts: [],
  hours: 'Call to confirm current hours and intake availability.',
  tags: [],
  review: {
    reviewedAt: '2026-08-01T15:37:42.285Z',
    reviewDueAt: '2026-08-01T23:59:59.999Z',
    status: 'exception',
    sources: [{ name: 'SAMHSA', url: 'https://example.org', kind: 'government' }],
  },
};

describe('ResourceCard review dates', () => {
  it('shows a calendar day for national ISO timestamps instead of the raw string', () => {
    render(<ResourceCard resource={resource} onSelect={() => {}} />);
    expect(screen.getByText(/needs confirmation/i)).toBeInTheDocument();
    expect(screen.getByText('Aug 1, 2026')).toBeInTheDocument();
    expect(screen.queryByText(/T15:37:42/)).not.toBeInTheDocument();
  });
});
