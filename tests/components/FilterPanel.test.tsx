import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FilterPanel } from '../../src/components/FilterPanel';

const baseProps = {
  selectedCategory: 'all',
  onCategoryChange: () => {},
  sortBy: 'relevance' as const,
  onSortChange: () => {},
  totalResultsCount: 0,
};

describe('FilterPanel result copy', () => {
  it('does not claim zero listings when a national location has not been chosen', () => {
    render(
      <FilterPanel
        {...baseProps}
        awaitingLocation
        resultsContext="from national food, medical, and behavioral-health directories"
      />
    );
    expect(screen.getByText(/enter a zip or use your location to search/i)).toBeInTheDocument();
    expect(screen.queryByText(/showing 0 resources/i)).not.toBeInTheDocument();
  });

  it('reports the result count once a search can run', () => {
    render(
      <FilterPanel
        {...baseProps}
        totalResultsCount={11}
        resultsContext="in the Gainesville, FL area"
      />
    );
    expect(screen.getByText(/showing 11 resources in the gainesville, fl area/i)).toBeInTheDocument();
  });

  it('does not claim zero listings while the first page is still loading', () => {
    render(
      <FilterPanel
        {...baseProps}
        searching
        resultsContext="from national food, medical, and behavioral-health directories"
      />
    );
    expect(
      screen.getByText(/searching from national food, medical, and behavioral-health directories/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/showing 0 resources/i)).not.toBeInTheDocument();
  });

  it('does not claim zero listings when the directory request failed', () => {
    render(
      <FilterPanel
        {...baseProps}
        searchFailed
        resultsContext="from national food, medical, and behavioral-health directories"
      />
    );
    expect(screen.getByText(/couldn't load listings from national/i)).toBeInTheDocument();
    expect(screen.queryByText(/showing 0 resources/i)).not.toBeInTheDocument();
  });

  it('lists supplied categories in the caller order, not the local-demo list order', () => {
    render(
      <FilterPanel
        {...baseProps}
        availableCategoryIds={[
          'all',
          'food-assistance',
          'summer-meals',
          'medical-care',
          'mental-health',
          'substance-use',
          'detox',
        ]}
      />
    );
    const pills = screen.getAllByRole('button');
    expect(pills.map((pill) => pill.textContent)).toEqual([
      'All services',
      'Food pantries & kitchens',
      "Kids' summer meals",
      'Medical care',
      'Mental health',
      'Substance-use help',
      'Detox',
    ]);
  });

  it('does not treat the first page as the entire nearby directory', () => {
    render(
      <FilterPanel
        {...baseProps}
        totalResultsCount={390}
        shownCount={50}
        radiusMiles={75}
        distanceAvailable
        sortBy="distance"
        resultsContext="from national food, medical, and behavioral-health directories"
      />
    );
    expect(screen.getByText(/showing 50 of 390 resources/i)).toBeInTheDocument();
    expect(screen.getByText(/within about 75 miles/i)).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /relevance/i })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: /distance \(nearest\)/i })).toBeInTheDocument();
  });
});
