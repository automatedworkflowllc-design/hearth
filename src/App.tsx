import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import Layout from './components/Layout';
import { Hero, SEARCH_INPUT_ID } from './components/Hero';
import { SafetyBar } from './components/SafetyBar';
import { FilterPanel } from './components/FilterPanel';
import { ResourceCard } from './components/ResourceCard';
import { ResourceDetailModal } from './components/ResourceDetailModal';
import { LocationControl } from './components/LocationControl';
import { ResourceMap } from './components/ResourceMap';
import { CoverageStrip } from './components/CoverageStrip';
import { HowItWorks } from './components/HowItWorks';
import { ResultsSkeleton } from './components/ResultsSkeleton';
import { useGeolocation } from './hooks/useGeolocation';
import { useAccessibility } from './hooks/useAccessibility';
import { useResources } from './hooks/useResources';
import { getConfiguredProvider } from './providers/resourceProvider';
import type { Resource } from './types/index';
import { zipToCoords } from './data/gainesvilleZips';
import { directorySearchHref, parseDirectorySearchParams } from './utils/searchParams';
import { prefersReducedMotion } from './utils/place';
import { AlertCircle, List as ListIcon, Map as MapIcon, MapPin } from 'lucide-react';

type ViewMode = 'list' | 'map';
const RESULTS_HEADING_ID = 'resource-results';
const RESOURCE_PROVIDER = getConfiguredProvider();
const IS_NATIONAL_DIRECTORY = RESOURCE_PROVIDER.coverage === 'national';

export const App: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('');
  // Debounced copy of the query for the network request. Typing "food pantry"
  // used to fire 11 worker round-trips and 11 list-disappearing flashes; the
  // input stays instant, the request waits for a 300ms pause.
  const [debouncedQuery, setDebouncedQuery] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchQuery), 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedNeed, setSelectedNeed] = useState<
    | 'all'
    | 'food'
    | 'food-assistance'
    | 'summer-meals'
    | 'medical-care'
    | 'mental-health'
    | 'substance-use'
    | 'detox'
  >('all');
  const [sortBy, setSortBy] = useState<'relevance' | 'name' | 'distance'>('relevance');
  const [selectedLanguage, setSelectedLanguage] = useState('all');
  const [wheelchairOnly, setWheelchairOnly] = useState(false);
  const [selectedResource, setSelectedResource] = useState<Resource | null>(null);
  const [view, setView] = useState<ViewMode>('list');

  const { location, status, error, requestGps, setFromZip, setFromPostalCode, clear } = useGeolocation();
  const a11y = useAccessibility();
  const focusResultsAfterSearch = useRef(false);

  // Set the default distance sort in the same user action that starts location
  // selection. React batches these updates, so the national provider never
  // receives a throwaway relevance request before the distance request.
  const prepareDistanceSort = useCallback(() => {
    setSortBy((current) => (current === 'relevance' ? 'distance' : current));
  }, []);

  const focusSearch = useCallback(() => {
    const el = document.getElementById(SEARCH_INPUT_ID) as HTMLInputElement | null;
    if (!el) return;
    el.focus();
    el.scrollIntoView?.({
      block: 'center',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, []);

  const focusLocation = useCallback(() => {
    const el = document.getElementById('zip-input') as HTMLInputElement | null;
    if (!el) return;
    el.focus();
    el.scrollIntoView?.({
      block: 'center',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, []);

  const focusResults = useCallback(() => {
    const heading = document.getElementById(RESULTS_HEADING_ID);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView?.({
      block: 'start',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, []);

  const handleRequestGps = useCallback(() => {
    prepareDistanceSort();
    focusResultsAfterSearch.current = true;
    requestGps();
  }, [prepareDistanceSort, requestGps]);
  const handleSetFromZip = useCallback((coords: { lat: number; lng: number }, zip: string) => {
    prepareDistanceSort();
    focusResultsAfterSearch.current = true;
    setFromZip(coords, zip);
  }, [prepareDistanceSort, setFromZip]);
  const handleSetFromPostalCode = useCallback((zip: string) => {
    prepareDistanceSort();
    focusResultsAfterSearch.current = true;
    setFromPostalCode(zip);
  }, [prepareDistanceSort, setFromPostalCode]);

  const resourceRequest = useMemo(() => ({
    query: debouncedQuery,
    category: IS_NATIONAL_DIRECTORY ? 'all' : selectedCategory,
    need: IS_NATIONAL_DIRECTORY ? selectedNeed : undefined,
    userLocation: location ?? undefined,
    sortBy,
    language: selectedLanguage,
    wheelchairAccessibleOnly: wheelchairOnly,
    limit: 50,
  }), [
    debouncedQuery,
    selectedCategory,
    selectedNeed,
    location,
    sortBy,
    selectedLanguage,
    wheelchairOnly,
  ]);
  const shouldSearchResources = RESOURCE_PROVIDER.coverage !== 'national' || Boolean(location);
  const {
    resources,
    total,
    facets,
    status: dataStatus,
    error: dataError,
    zipRecognized,
    nextCursor,
    loadMore,
    loadingMore,
    loadMoreError,
    searchCoverage,
    coverage,
  } = useResources(RESOURCE_PROVIDER, resourceRequest, shouldSearchResources);
  const needsNationalLocation = coverage === 'national' && !location;

  // If GPS selection fails, restore a valid non-distance sort while the
  // distance option is unavailable.
  useEffect(() => {
    if (location) {
      setSortBy((current) => (current === 'relevance' ? 'distance' : current));
    } else if (status !== 'idle' && status !== 'locating') {
      setSortBy((current) => (current === 'distance' ? 'relevance' : current));
    }
  }, [location, status]);

  // Reset the sort synchronously on clear so the sort <select> is never left showing
  // "distance" after its option is removed (avoids a one-commit value/option mismatch).
  const handleClearLocation = () => {
    clear();
    setSortBy((s) => (s === 'distance' ? 'relevance' : s));
  };

  useEffect(() => {
    const { zip, need } = parseDirectorySearchParams(window.location.search);
    if (need && IS_NATIONAL_DIRECTORY) setSelectedNeed(need);
    if (!zip) return;
    prepareDistanceSort();
    if (IS_NATIONAL_DIRECTORY) {
      setFromPostalCode(zip);
      return;
    }
    const coords = zipToCoords(zip);
    if (coords) setFromZip(coords, zip);
    // Apply a shared ?zip= once on entry. Do not write the URL automatically —
    // a ZIP in history is a privacy cost, so copying a link stays explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!focusResultsAfterSearch.current) return;
    if (!location || dataStatus === 'loading') return;
    focusResultsAfterSearch.current = false;
    focusResults();
  }, [location, dataStatus, focusResults]);

  // Stable identity so the modal's focus-trap/scroll-lock effect runs on open/close only,
  // not on every re-render of App (e.g. typing in search).
  const closeModal = useCallback(() => setSelectedResource(null), []);

  const showCategory = useCallback((category: string) => {
    setSearchQuery('');
    if (IS_NATIONAL_DIRECTORY) {
      setSelectedNeed(
        category as
          | 'all'
          | 'food'
          | 'food-assistance'
          | 'summer-meals'
          | 'medical-care'
          | 'mental-health'
          | 'substance-use'
          | 'detox'
      );
    } else {
      setSelectedCategory(category);
    }
    setView('list');
    requestAnimationFrame(() => {
      const zipField = document.getElementById('zip-input');
      if (IS_NATIONAL_DIRECTORY && zipField) {
        zipField.focus();
        zipField.scrollIntoView?.({
          block: 'center',
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        });
        return;
      }
      focusResults();
    });
  }, [focusResults]);

  const filteredResources = resources;

  return (
    <Layout accessibility={a11y} onSearchClick={focusSearch}>
      <div className="space-y-6">
        {/* Crisis lines first: correctly scoped (911 danger / 988 talk / DV hotline), calm not alarming. */}
        <SafetyBar />

        {/* Hero owns the page's single <h1> and the real search input. */}
        <Hero
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onSearchSubmit={needsNationalLocation ? focusLocation : focusResults}
          onCategorySelect={showCategory}
          nationalDirectory={IS_NATIONAL_DIRECTORY}
        />

        {/* Location is the national search gate — keep it above filters so "0 resources" is never the first impression. */}
        <LocationControl
          location={location}
          status={status}
          error={error}
          onRequestGps={handleRequestGps}
          onSetZip={handleSetFromZip}
          onSetPostalCode={handleSetFromPostalCode}
          nationalCoverage={coverage === 'national'}
          onClear={handleClearLocation}
          searching={!needsNationalLocation && dataStatus === 'loading' && resources.length === 0}
          searchFailed={!needsNationalLocation && dataStatus === 'error'}
          shareHref={
            location?.source === 'zip' && location.label
              ? directorySearchHref(
                  location.label,
                  IS_NATIONAL_DIRECTORY ? selectedNeed : undefined
                )
              : null
          }
        />

        <CoverageStrip nationalDirectory={coverage === 'national'} />

        {needsNationalLocation && <HowItWorks />}

        {/* Category + sort controls (search itself lives in the Hero). */}
        <FilterPanel
          selectedCategory={IS_NATIONAL_DIRECTORY ? selectedNeed : selectedCategory}
          onCategoryChange={
            IS_NATIONAL_DIRECTORY
              ? (need) =>
                  setSelectedNeed(
                    need as
                      | 'all'
                      | 'food'
                      | 'food-assistance'
                      | 'summer-meals'
                      | 'medical-care'
                      | 'mental-health'
                      | 'substance-use'
                      | 'detox'
                  )
              : setSelectedCategory
          }
          sortBy={sortBy}
          onSortChange={setSortBy}
          totalResultsCount={needsNationalLocation ? 0 : total}
          shownCount={needsNationalLocation ? 0 : resources.length}
          radiusMiles={searchCoverage?.radiusMiles}
          distanceAvailable={!!location}
          availableLanguages={facets.languages}
          selectedLanguage={selectedLanguage}
          onLanguageChange={setSelectedLanguage}
          wheelchairFilterAvailable={facets.hasWheelchairData}
          wheelchairOnly={wheelchairOnly}
          onWheelchairOnlyChange={setWheelchairOnly}
          awaitingLocation={needsNationalLocation}
          searching={!needsNationalLocation && dataStatus === 'loading' && resources.length === 0}
          searchFailed={!needsNationalLocation && dataStatus === 'error'}
          resultsContext={
            coverage === 'national'
              ? 'from national food, medical, and behavioral-health directories'
              : 'in the Gainesville, FL area'
          }
          availableCategoryIds={
            coverage === 'national'
              ? [
                  'all',
                  'food-assistance',
                  'summer-meals',
                  'medical-care',
                  'mental-health',
                  'substance-use',
                  'detox',
                ]
              : ['all', 'food', 'shelter', 'health', 'legal', 'support']
          }
        />

        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {needsNationalLocation
            ? 'Enter a ZIP code or use your location to search the national directory.'
            : dataStatus === 'loading' && resources.length === 0
              ? 'Searching for resources.'
              : dataStatus === 'ready' && resources.length > 0
                ? `Showing ${resources.length} of ${total} resources.`
                : ''}
        </div>
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h2
            id={RESULTS_HEADING_ID}
            tabIndex={-1}
            className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-main focus:outline-none"
          >
            Help near {location?.label ? `ZIP ${location.label}` : location?.source === 'gps' ? 'your location' : 'you'}
          </h2>
          <div className="inline-flex rounded-xl border border-border bg-surface p-1" role="group" aria-label="View mode">
            <button
              onClick={() => setView('list')}
              aria-pressed={view === 'list'}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 font-display text-xs font-bold transition ${
                view === 'list' ? 'bg-primary text-inverse' : 'text-muted hover:bg-card-hover'
              }`}
            >
              <ListIcon className="h-4 w-4" aria-hidden="true" /> List
            </button>
            <button
              onClick={() => setView('map')}
              aria-pressed={view === 'map'}
              disabled={needsNationalLocation || filteredResources.length === 0}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-1.5 font-display text-xs font-bold transition ${
                view === 'map' ? 'bg-primary text-inverse' : 'text-muted hover:bg-card-hover'
              }`}
            >
              <MapIcon className="h-4 w-4" aria-hidden="true" /> Map
            </button>
          </div>
        </div>

        {dataStatus === 'loading' && resources.length > 0 ? (
          <p className="text-sm text-muted" role="status">
            Updating results…
          </p>
        ) : null}

        {/* Results -- loading/error (from the ResourceProvider async boundary) first, then the
            empty state, which wins in BOTH views so the 211 fallback is never lost. */}
        {dataStatus === 'loading' && resources.length === 0 ? (
          <ResultsSkeleton />
        ) : dataStatus === 'error' ? (
          <div role="alert" className="bg-surface rounded-2xl p-12 text-center border border-border shadow-sm">
            <h2 className="font-display text-lg font-bold text-main mb-1">Couldn't load the directory</h2>
            <p className="text-muted text-sm max-w-md mx-auto">
              {dataError} Please dial{' '}
              <a className="text-primary font-semibold underline" href="tel:211">211</a> for a live referral.
            </p>
          </div>
        ) : needsNationalLocation ? (
          <div className="rounded-2xl border border-border bg-surface p-8 text-center shadow-sm sm:p-12">
            <MapPin className="mx-auto mb-3 h-12 w-12 text-primary" aria-hidden="true" />
            <h3 className="mb-1 font-display text-lg font-bold text-main">Where should we look?</h3>
            <p className="mx-auto mb-4 max-w-md text-sm text-muted">
              Enter a ZIP code above or use your device location to see nearby food, medical,
              and behavioral-health listings. Your search location is not stored by Hearth.
            </p>
            <div className="flex flex-col items-center justify-center gap-2 sm:flex-row">
              <button
                type="button"
                onClick={focusLocation}
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 py-2.5 font-display text-xs font-bold text-inverse hover:bg-primary-hover"
              >
                Enter a ZIP code
              </button>
              <a
                href="tel:211"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 py-2.5 font-display text-xs font-bold text-primary hover:bg-card-hover"
              >
                Or call 211 now
              </a>
            </div>
          </div>
        ) : filteredResources.length === 0 ? (
          <div className="bg-surface rounded-2xl p-12 text-center border border-border shadow-sm">
            <AlertCircle className="mx-auto mb-3 h-12 w-12 text-muted" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-main mb-1">
              {zipRecognized === false
                ? "We don't recognize that ZIP code"
                : 'No resources found'}
            </h2>
            <p className="text-muted text-sm max-w-md mx-auto mb-4">
              {zipRecognized === false
                ? 'The directory has no location data for that ZIP, so nothing nearby can be shown — it does not mean there is no help near you. Double-check the digits, try a neighboring ZIP or your device location, or dial 211 for a live referral.'
                : 'No resources match your current search. Try a different keyword or category, or dial 211 for a live referral.'}
            </p>
            <button
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
                setSelectedNeed('all');
                setSelectedLanguage('all');
                setWheelchairOnly(false);
              }}
              className="min-h-11 px-4 py-2.5 bg-primary text-inverse font-display font-bold text-xs rounded-xl hover:bg-primary-hover transition-colors"
            >
              Reset filters
            </button>
          </div>
        ) : view === 'map' ? (
          <ResourceMap resources={filteredResources} userLocation={location} onSelect={setSelectedResource} />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredResources.map((resource) => (
              <ResourceCard key={resource.id} resource={resource} onSelect={(res) => setSelectedResource(res)} />
            ))}
          </div>
        )}

        {!needsNationalLocation && filteredResources.length > 0 && nextCursor ? (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 py-2.5 font-display text-sm font-bold text-inverse hover:bg-primary-hover disabled:cursor-wait"
            >
              {loadingMore ? 'Loading more…' : 'Show more nearby listings'}
            </button>
            <p className="text-xs text-muted">
              {Math.max(0, total - filteredResources.length)} more in this search
              {typeof searchCoverage?.radiusMiles === 'number'
                ? ` · within about ${searchCoverage.radiusMiles} miles`
                : ''}
            </p>
            {loadMoreError ? (
              <p className="text-xs font-medium text-danger" role="alert">
                {loadMoreError}
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Closing hope/community note -- the brand's voice, and honest about what is free:
            Hearth itself, not every third-party organization's pricing. */}
        <section className="rounded-2xl bg-card-hover px-6 py-8 sm:px-8">
          <p className="font-serif text-xl italic leading-snug text-main sm:text-2xl max-w-2xl">
            Asking for help is how a community takes care of its own.
          </p>
          <p className="mt-3 text-sm text-muted max-w-2xl">
            Free to search · no account · no advertising. Each listing shows its source and
            when it was last reviewed. Call before traveling.
          </p>
        </section>

        {/* Detail Modal */}
        <ResourceDetailModal resource={selectedResource} onClose={closeModal} />
      </div>
    </Layout>
  );
};

export default App;
