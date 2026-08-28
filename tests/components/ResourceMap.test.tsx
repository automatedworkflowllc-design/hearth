import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import type { Resource } from '../../src/types/index';

// Capture the positions react-leaflet would render markers at, without a real map.
const leafletCalls = vi.hoisted(() => ({
  markerPositions: [] as unknown[],
  mapCenters: [] as unknown[],
  tileLayers: 0,
  setViewCalls: [] as Array<{ center: unknown; zoom?: number }>,
}));

vi.mock('react-leaflet', () => ({
  MapContainer: ({ center, children }: { center?: unknown; children?: React.ReactNode }) => {
    leafletCalls.mapCenters.push(center);
    return <div data-testid="resource-map">{children}</div>;
  },
  TileLayer: () => {
    leafletCalls.tileLayers += 1;
    return null;
  },
  Marker: ({ position, children }: { position: unknown; children?: React.ReactNode }) => {
    leafletCalls.markerPositions.push(position);
    return <div>{children}</div>;
  },
  Popup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  CircleMarker: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  useMap: () => ({
    setView: (center: unknown, zoom?: number) => {
      leafletCalls.setViewCalls.push({ center, zoom });
    },
    fitBounds: () => {},
  }),
}));
vi.mock('leaflet', () => ({ default: { divIcon: () => ({}) } }));

import { ResourceMap } from '../../src/components/ResourceMap';

const GAINESVILLE = [29.6516, -82.3248];

const data: Resource[] = [
  { id: 'mapped', name: 'Mapped Org', category: 'food', description: 'x', location: { lat: 34.07, lng: -118.4 }, contacts: [], hours: '', tags: [] },
  { id: 'nocoord', name: 'No Coord Org', category: 'shelter', description: 'x', location: { city: 'Gainesville' }, contacts: [], hours: '', tags: [] },
];

describe('ResourceMap coord handling (the 0,0 locus)', () => {
  it('renders a marker ONLY for resources with coordinates and notes the excluded one', () => {
    leafletCalls.markerPositions.length = 0;
    leafletCalls.mapCenters.length = 0;
    leafletCalls.tileLayers = 0;
    leafletCalls.setViewCalls.length = 0;
    render(<ResourceMap resources={data} userLocation={null} onSelect={() => {}} />);
    // Exactly one marker, at the mapped org's coords -- the coord-less org is never pinned (no 0,0).
    expect(leafletCalls.markerPositions).toEqual([[34.07, -118.4]]);
    expect(leafletCalls.mapCenters).toEqual([[34.07, -118.4]]);
    expect(leafletCalls.setViewCalls.some((call) => JSON.stringify(call.center) === JSON.stringify(GAINESVILLE))).toBe(false);
    expect(screen.getByTestId('resource-map')).toBeInTheDocument();
    // ...and the honest "not shown on the map" notice appears for it.
    expect(screen.getByText(/1 resource without a fixed street location/i)).toBeInTheDocument();
  });

  it('does not load map tiles or snap to Gainesville when nothing has a pin', () => {
    leafletCalls.markerPositions.length = 0;
    leafletCalls.mapCenters.length = 0;
    leafletCalls.tileLayers = 0;
    leafletCalls.setViewCalls.length = 0;
    render(
      <ResourceMap
        resources={[data[1]]}
        userLocation={{ source: 'zip', lat: 29.65, lng: -82.32, label: '32601' }}
        onSelect={() => {}}
      />
    );
    expect(leafletCalls.mapCenters).toEqual([]);
    expect(leafletCalls.tileLayers).toBe(0);
    expect(leafletCalls.setViewCalls).toEqual([]);
    expect(screen.queryByTestId('resource-map')).not.toBeInTheDocument();
    expect(screen.getByText(/nothing on this page has a map pin/i)).toBeInTheDocument();
  });
});
