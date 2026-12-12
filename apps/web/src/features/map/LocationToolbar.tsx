import type { ReactNode } from 'react';
import { FeedbackBanner } from '../../components/FeedbackBanner.tsx';
import { MapPinIcon } from '../../components/Icons.tsx';
import { CITY_PRESETS, type CityPreset } from '../../lib/geo.ts';
import type { GeoCoordinates } from '../../types/api.ts';

export interface LocationToolbarProps {
  userLocation: GeoCoordinates | null;
  activeCityId: string | null;
  locationLabel: string | null;
  isLocating: boolean;
  locationError: string | null;
  onRequestBrowserLocation: () => void;
  onSelectCity: (city: CityPreset) => void;
  onReset: () => void;
  extraControls?: ReactNode;
}

export function LocationToolbar({
  userLocation,
  activeCityId,
  locationLabel,
  isLocating,
  locationError,
  onRequestBrowserLocation,
  onSelectCity,
  onReset,
  extraControls
}: LocationToolbarProps) {
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onRequestBrowserLocation}
          disabled={isLocating}
          className="sc-btn sc-btn-secondary min-h-11"
        >
          <MapPinIcon className="h-4 w-4 shrink-0 text-accent" />
          <span>{isLocating ? 'Locating…' : 'Use my location'}</span>
        </button>

        {CITY_PRESETS.map((city) => {
          const isSelected = activeCityId === city.id;
          return (
            <button
              key={city.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectCity(city)}
              className={
                isSelected
                  ? 'sc-btn min-h-11 border-ink bg-accent-soft text-accent-soft-ink'
                  : 'sc-btn sc-btn-secondary min-h-11'
              }
            >
              {city.name}
            </button>
          );
        })}

        {userLocation || locationError ? (
          <button
            type="button"
            onClick={onReset}
            className="sc-btn sc-btn-secondary min-h-11"
          >
            Reset
          </button>
        ) : null}

        {extraControls}
      </div>

      {locationError ? (
        <FeedbackBanner variant="error">
          <span>{locationError}</span>
        </FeedbackBanner>
      ) : null}

      {userLocation && locationLabel ? (
        <p role="status" className="text-xs font-semibold text-ink-2 tabular-nums">
          Sorted nearest to {locationLabel} ({userLocation.lat.toFixed(4)},{' '}
          {userLocation.lng.toFixed(4)})
        </p>
      ) : null}
    </div>
  );
}
