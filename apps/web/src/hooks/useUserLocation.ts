import { useCallback, useEffect, useRef, useState } from 'react';
import type { CityPreset } from '../lib/geo.ts';
import type { GeoCoordinates } from '../types/api.ts';

export interface UseUserLocationResult {
  userLocation: GeoCoordinates | null;
  activeCityId: string | null;
  locationLabel: string | null;
  isLocating: boolean;
  locationError: string | null;
  requestBrowserLocation: () => void;
  selectCityPreset: (city: CityPreset) => void;
  resetLocation: () => void;
}

export function useUserLocation(): UseUserLocationResult {
  const [userLocation, setUserLocation] = useState<GeoCoordinates | null>(null);
  const [activeCityId, setActiveCityId] = useState<string | null>(null);
  const [locationLabel, setLocationLabel] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const generation = useRef(0);
  const invalidate = useCallback(() => { generation.current++; }, []);
  useEffect(() => invalidate, [invalidate]);

  const requestBrowserLocation = useCallback(() => {
    if (
      typeof navigator === 'undefined' ||
      !('geolocation' in navigator) ||
      typeof navigator.geolocation?.getCurrentPosition !== 'function'
    ) {
      setLocationError('Browser geolocation is unavailable here. Pick a city preset instead.');
      return;
    }

    setIsLocating(true);
    setLocationError(null);

    const request = ++generation.current;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (request !== generation.current) {
          return;
        }
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        setUserLocation({ lat, lng });
        setActiveCityId(null);
        setLocationLabel('Your current location');
        setLocationError(null);
        setIsLocating(false);
      },
      (error) => {
        if (request !== generation.current) {
          return;
        }
        let message = 'Unable to read your location. Pick a city preset instead.';
        if (error.code === 1) {
          message = 'Location permission was denied. Pick a city preset instead.';
        } else if (error.code === 2) {
          message = 'Current location is unavailable. Pick a city preset instead.';
        } else if (error.code === 3) {
          message = 'Location lookup timed out. Try again or pick a city preset.';
        }
        setLocationError(message);
        setIsLocating(false);
      },
      {
        enableHighAccuracy: false,
        timeout: 10_000,
        maximumAge: 60_000
      }
    );
  }, []);

  const selectCityPreset = useCallback((city: CityPreset) => {
    generation.current++;
    setUserLocation({ lat: city.lat, lng: city.lng });
    setActiveCityId(city.id);
    setLocationLabel(city.name);
    setLocationError(null);
    setIsLocating(false);
  }, []);

  const resetLocation = useCallback(() => {
    generation.current++;
    setUserLocation(null);
    setActiveCityId(null);
    setLocationLabel(null);
    setLocationError(null);
    setIsLocating(false);
  }, []);

  return {
    userLocation,
    activeCityId,
    locationLabel,
    isLocating,
    locationError,
    requestBrowserLocation,
    selectCityPreset,
    resetLocation
  };
}
