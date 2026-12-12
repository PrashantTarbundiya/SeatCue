import { ui } from '../../components/ui.ts';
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
  variant?: 'default' | 'catalogue';
  nearbyFirst?: boolean;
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
  variant = 'default',
  nearbyFirst = true,
  extraControls
}: LocationToolbarProps) {
  const catalogue = variant === 'catalogue';
  const locationButton = catalogue
    ? `${ui.button} border-transparent bg-accent-soft text-accent-soft-ink hover:bg-paper`
    : ui.secondary;
  const cityButton = `${ui.button} border-transparent px-3! text-paper hover:bg-paper/10 aria-pressed:bg-paper aria-pressed:text-ink`;

  return (
    <div className={catalogue ? 'space-y-3 rounded-card bg-ink p-3 text-paper sm:px-4' : 'space-y-2.5'}>
      <div className={catalogue ? 'flex flex-wrap items-center gap-1 sm:gap-2 max-sm:[&_button]:min-h-9 max-sm:[&_button]:px-2! max-sm:[&_button]:text-xs' : 'flex flex-wrap items-center gap-2'}>
        <button
          type="button"
          onClick={onRequestBrowserLocation}
          disabled={isLocating}
          className={locationButton}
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
                catalogue ? cityButton : isSelected
                  ? `${ui.button} border-ink bg-accent-soft text-accent-soft-ink`
                  : ui.secondary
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
            className={catalogue ? cityButton : ui.secondary}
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
        <p role="status" className={`text-xs font-semibold tabular-nums ${catalogue ? 'px-2 text-paper-3' : 'text-ink-2'}`}>
          {nearbyFirst ? 'Sorted nearest to' : 'Distance from'} {locationLabel} ({userLocation.lat.toFixed(4)},{' '}
          {userLocation.lng.toFixed(4)})
        </p>
      ) : null}
    </div>
  );
}
